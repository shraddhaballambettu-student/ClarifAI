"""Optional federated ambiguity classifier used as a supporting signal."""

from functools import lru_cache
from pathlib import Path


CHECKPOINT_PATH = (
    Path(__file__).resolve().parents[1]
    / "federated"
    / "federated_ambiguity.pt"
)


@lru_cache(maxsize=1)
def _load_model():
    import torch
    from federated.training import load_checkpoint

    if not CHECKPOINT_PATH.is_file():
        return None

    model, checkpoint = load_checkpoint(CHECKPOINT_PATH)
    model.eval()

    return torch, model, checkpoint


def predict_ambiguity(text: str) -> dict | None:
    """Return classifier probabilities without deciding whether to show a popup."""

    if not isinstance(text, str) or not text.strip():
        return None

    try:
        loaded = _load_model()

        if loaded is None:
            return None

        torch, model, checkpoint = loaded
        from federated.training import _vectorize

        with torch.inference_mode():
            probabilities = torch.softmax(
                model(_vectorize(text).unsqueeze(0)),
                dim=1,
            )[0]

        return {
            "clear_probability": float(probabilities[0].item()),
            "ambiguous_probability": float(probabilities[1].item()),
            "predicted_class": int(probabilities.argmax().item()),
            "dataset_count": int(checkpoint["dataset_count"]),
            "rounds": int(checkpoint["rounds"]),
        }

    except Exception:
        # The main LLM and fallback must continue working if this model fails.
        return None
