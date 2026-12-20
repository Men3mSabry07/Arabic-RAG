import os

from datasets import load_dataset, load_from_disk
from datasets import concatenate_datasets

if os.path.exists("Data/dataset_dict.json"):
    dataset = load_from_disk("Data")
    print("Dataset already exists.")

else:
    dataset = load_dataset("HeshamHaroon/ArabicRAGB")

    data = concatenate_datasets([dataset["train"], dataset["test"]])

    data.to_json("Data/raw.jsonl", force_ascii=False)
