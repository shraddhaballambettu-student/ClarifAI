from pathlib import Path

import pytest

from federated.training import load_checkpoint, load_labeled_dataset, train_federated


def test_simulated_fedavg_trains_three_clients_and_saves_checkpoint(tmp_path):
    root = Path(__file__).resolve().parents[1]
    dataset = root / "federated" / "ambiguity_training.csv"
    checkpoint_path = tmp_path / "global.pt"
    result = train_federated(
        dataset,
        num_clients=3,
        rounds=2,
        checkpoint_path=checkpoint_path,
    )

    assert len(result["history"]) == 2
    assert all(len(round_data["client_sample_counts"]) == 3 for round_data in result["history"])
    assert all(round_data["training_loss"] >= 0 for round_data in result["history"])
    assert {"loss", "accuracy", "precision", "recall", "f1"} <= set(
        result["validation_metrics"]
    )
    model, checkpoint = load_checkpoint(checkpoint_path)
    assert model is not None
    assert checkpoint["rounds"] == 2
    assert checkpoint["dataset_count"] == 80


def test_dataset_validation_rejects_missing_or_invalid_labels(tmp_path):
    bad_dataset = tmp_path / "bad.csv"
    bad_dataset.write_text(
        "sentence,label\n"
        + "\n".join(f"Sentence {index}," for index in range(12)),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="invalid label"):
        load_labeled_dataset(bad_dataset)


def test_three_clients_are_required(tmp_path):
    root = Path(__file__).resolve().parents[1]
    with pytest.raises(ValueError, match="three simulated clients"):
        train_federated(
            root / "federated" / "ambiguity_training.csv",
            num_clients=2,
            rounds=1,
            checkpoint_path=tmp_path / "not-created.pt",
        )
