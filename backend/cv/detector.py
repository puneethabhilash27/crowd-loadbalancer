import numpy as np
from ultralytics import YOLO


class PersonDetector:
    PERSON_CLASS_ID = 0

    def __init__(self, model_path="yolov8n.pt", conf_threshold=0.35):
        self.model = YOLO(model_path)
        self.conf_threshold = conf_threshold

    def detect(self, frame):
        """Returns an (N, 5) float32 array of [x1, y1, x2, y2, confidence]
        in pixels -- the row format ByteTrack expects, so a tracker can be
        inserted between detect() and drawing without changing either side."""
        results = self.model.predict(
            frame,
            classes=[self.PERSON_CLASS_ID],
            conf=self.conf_threshold,
            verbose=False,
        )
        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            return np.empty((0, 5), dtype=np.float32)
        dets = np.hstack(
            [boxes.xyxy.cpu().numpy(), boxes.conf.view(-1, 1).cpu().numpy()]
        )
        return dets.astype(np.float32)
