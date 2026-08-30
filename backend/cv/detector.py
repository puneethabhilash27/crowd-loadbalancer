import os

import numpy as np
from sahi import AutoDetectionModel
from sahi.predict import get_sliced_prediction


class PersonDetector:
    PERSON_CLASS_ID = 0

    def __init__(self, model_path="yolov8n.pt", conf_threshold=0.35):
        self.use_sahi = os.getenv("AEGIS_USE_SAHI", "false").lower() in {"1", "true", "yes"}
        try:
            self.image_size = max(320, int(os.getenv("AEGIS_INFERENCE_SIZE", "960")))
        except ValueError:
            self.image_size = 960
        self.model = AutoDetectionModel.from_pretrained(
            model_type="ultralytics",
            model_path=model_path,
            confidence_threshold=conf_threshold,
            image_size=self.image_size,
        )
        self.conf_threshold = conf_threshold

    def detect(self, frame):
        """Returns an (N, 5) float32 array of [x1, y1, x2, y2, confidence]
        in pixels -- the row format ByteTrack expects, so a tracker can be
        inserted between detect() and drawing without changing either side."""
        if self.use_sahi:
            result = get_sliced_prediction(
                frame[:, :, ::-1],
                self.model,
                slice_height=768,
                slice_width=768,
                overlap_height_ratio=0.20,
                overlap_width_ratio=0.20,
                perform_standard_pred=False,
                verbose=0,
            )
            predictions = result.object_prediction_list
        else:
            # A single native YOLO pass is substantially cheaper than slicing
            # every frame and is sufficient for zone-level person counts.
            self.model.perform_inference(frame[:, :, ::-1])
            self.model.convert_original_predictions()
            predictions = self.model.object_prediction_list

        detections = [
            [*prediction.bbox.to_xyxy(), prediction.score.value]
            for prediction in predictions
            if prediction.category.id == self.PERSON_CLASS_ID
        ]
        if not detections:
            return np.empty((0, 5), dtype=np.float32)
        return np.asarray(detections, dtype=np.float32)
