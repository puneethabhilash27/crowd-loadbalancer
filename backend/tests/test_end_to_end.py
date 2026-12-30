import os
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

from backend.core import notifications, video, zones
from backend.core.main import app
from backend.cv import main as cv_main


class EndToEndTests(unittest.TestCase):
    def setUp(self):
        zones.reset()
        notifications.clear_events()
        video.camera_sources.clear()
        video.camera_source_names.clear()
        video.detector_processes.clear()
        video.camera_sources.update({camera["id"]: video.VIDEO_SOURCE for camera in video.cameras})
        self.client = TestClient(app)

    def test_cv_count_changes_reach_core_and_cross_thresholds(self):
        counts = iter([49, 50, 80])

        class FakeDetector:
            def detect(self, frame):
                count = next(counts, 80)
                return np.zeros((count, 5), dtype=np.float32)

        def publish(core_url, zone_id, density, timeout=2.0):
            response = self.client.post(f"/zones/{zone_id}/density", json={"density": density})
            return response.status_code == 200, str(response.url)

        with patch.object(cv_main, "send_density_update", side_effect=publish):
            result = cv_main.run_pipeline(
                str(video.VIDEO_SOURCE),
                "Z1",
                "http://core",
                FakeDetector(),
                max_frames=3,
                send_interval=0,
            )

        self.assertEqual(result["updates"], 3)
        zone = self.client.get("/zones/Z1").json()
        self.assertEqual(zone["density"], 80)
        self.assertEqual(zone["status"], "red")

    def test_threshold_transitions_and_alternate_route(self):
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 49}).json()["status"], "green")
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 50}).json()["status"], "yellow")
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 79}).json()["status"], "yellow")

        self.client.post("/zones/Z2/density", json={"density": 20})
        self.client.post("/zones/Z3/density", json={"density": 30})
        red = self.client.post("/zones/Z1/density", json={"density": 80}).json()
        self.assertEqual(red["status"], "red")
        recommendation = self.client.get("/recommendations/Z1").json()
        self.assertEqual(recommendation["recommendation"]["to_zone"], "Z2")

        event_types = {event["type"] for event in self.client.get("/notifications").json()}
        self.assertIn("yellow", event_types)
        self.assertIn("red", event_types)
        self.assertIn("route", event_types)

        recovered = self.client.post("/zones/Z1/density", json={"density": 10}).json()
        self.assertEqual(recovered["status"], "green")
        self.assertFalse(any(event["type"] == "green" for event in self.client.get("/notifications").json()))

    def test_multiple_zones_are_independent(self):
        expected = {"Z1": (10, "green"), "Z2": (50, "yellow"), "Z3": (80, "red"), "Z4": (79, "yellow")}
        for zone_id, (density, _) in expected.items():
            self.client.post(f"/zones/{zone_id}/density", json={"density": density})

        actual = {zone["id"]: (zone["density"], zone["status"]) for zone in self.client.get("/zones").json()}
        self.assertEqual(actual, expected)
        self.assertEqual(len(actual), 4)

    def test_zone_limits_are_configurable_and_reclassify_density(self):
        configured = self.client.post(
            "/zones/Z1/settings",
            json={"capacity": 30, "yellow_threshold": 10, "red_threshold": 20},
        )
        self.assertEqual(configured.status_code, 200)
        self.assertEqual(
            {configured.json()["capacity"], configured.json()["yellow_threshold"], configured.json()["red_threshold"]},
            {30, 10, 20},
        )

        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 9}).json()["status"], "green")
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 10}).json()["status"], "yellow")
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 20}).json()["status"], "red")
        self.assertEqual(self.client.post("/zones/Z1/density", json={"density": 30}).json()["status"], "red")

        self.assertEqual(
            self.client.post(
                "/zones/Z1/settings",
                json={"capacity": 30, "yellow_threshold": 20, "red_threshold": 10},
            ).status_code,
            422,
        )
        self.assertEqual(
            self.client.post(
                "/zones/Z1/settings",
                json={"capacity": 15, "yellow_threshold": 5, "red_threshold": 20},
            ).status_code,
            422,
        )

    def test_telegram_delivery_is_optional_and_triggered(self):
        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "test-token", "TELEGRAM_CHAT_ID": "test-chat"}):
            with patch("backend.core.notifications._send_telegram", return_value=True) as send:
                self.client.post("/zones/Z1/density", json={"density": 80})
                send.assert_called()
        red_event = next(event for event in self.client.get("/notifications").json() if event["type"] == "red")
        self.assertTrue(red_event["telegram_sent"])

    def test_camera_catalog_snapshot_and_stream_source(self):
        cameras = self.client.get("/cameras").json()
        self.assertEqual(len(cameras), 4)
        self.assertTrue(all(camera["source_available"] for camera in cameras))
        self.assertTrue(all(camera["stream_url"].startswith("/video/stream/") for camera in cameras))

        snapshot = self.client.get("/video/snapshot/CAM-01")
        self.assertEqual(snapshot.status_code, 200)
        self.assertEqual(snapshot.headers["content-type"], "image/jpeg")
        frame = next(video._generate_mjpeg(video.VIDEO_SOURCE, max_fps=1000))
        self.assertTrue(frame.startswith(b"--frame\r\nContent-Type: image/jpeg"))

    def test_cameras_are_idle_without_an_uploaded_or_explicit_demo_source(self):
        video.camera_sources.clear()
        with patch.object(video, "DEFAULT_STREAM_ENABLED", False):
            cameras = self.client.get("/cameras").json()
        self.assertTrue(all(not camera["source_available"] for camera in cameras))
        self.assertEqual(self.client.get("/video/snapshot/CAM-01").status_code, 503)

    def test_dashboard_upload_assigns_zone_and_starts_cv(self):
        with patch.object(video, "_launch_detector", return_value=None):
            response = self.client.post(
                "/video/upload",
                data={"zone_id": "Z2"},
                files={"file": ("uploaded-demo.mp4", b"demo-video", "video/mp4")},
            )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["zone_id"], "Z2")
        self.assertEqual(payload["camera_id"], "CAM-02")
        self.assertFalse(payload["process_started"])
        self.assertTrue(video.camera_sources["CAM-02"].exists())
        self.assertEqual(self.client.get("/cameras").json()[1]["source_name"], "uploaded-demo.mp4")
        video.camera_sources["CAM-02"].unlink(missing_ok=True)
        video.camera_sources.pop("CAM-02", None)
        video.camera_source_names.pop("CAM-02", None)

    def test_cv_launcher_uses_project_venv_and_unbuffered_output(self):
        source = Path(video.VIDEO_SOURCE)
        fake_process = type("FakeProcess", (), {"poll": lambda self: None})()
        with patch.object(video.subprocess, "Popen", return_value=fake_process) as popen:
            process = video._launch_detector(source, "Z1")
        self.assertIs(process, fake_process)
        command = popen.call_args.args[0]
        self.assertEqual(command[1:4], ["-u", "-m", "backend.cv.main"])
        self.assertEqual(command[command.index("--zone") + 1], "Z1")
        self.assertEqual(popen.call_args.kwargs["cwd"], str(video.PROJECT_ROOT))


if __name__ == "__main__":
    unittest.main()
