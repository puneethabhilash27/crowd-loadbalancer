import numpy as np
from sahi import AutoDetectionModel
from sahi.predict import get_sliced_prediction


class PersonDetector:
    PERSON_CLASS_ID = 0

    def __init__(self, model_path="yolov8n.pt", conf_threshold=0.35):
        self.model = AutoDetectionModel.from_pretrained(
            model_type="ultralytics",
            model_path=model_path,
            confidence_threshold=conf_threshold,
        )
        self.conf_threshold = conf_threshold

    def detect(self, frame):
        """Returns an (N, 5) float32 array of [x1, y1, x2, y2, confidence]
        in pixels -- the row format ByteTrack expects, so a tracker can be
        inserted between detect() and drawing without changing either side."""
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

        detections = [
            [*prediction.bbox.to_xyxy(), prediction.score.value]
            for prediction in result.object_prediction_list
            if prediction.category.id == self.PERSON_CLASS_ID
        ]
        if not detections:
            return np.empty((0, 5), dtype=np.float32)
        return np.asarray(detections, dtype=np.float32)
