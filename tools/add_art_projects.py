#!/usr/bin/env python3
"""Add new art entries to data/projects.json by scanning /images."""

from __future__ import annotations

import json
from pathlib import Path
import re


def slugify(value: str) -> str:
    value = value.lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-") or "project"


def next_id(title: str, existing_ids: set[str]) -> str:
    slug = slugify(title)
    pattern = re.compile(rf"^{re.escape(slug)}-(\d+)$")
    max_index = -1
    for item_id in existing_ids:
        match = pattern.match(item_id)
        if match:
            max_index = max(max_index, int(match.group(1)))
    return f"{slug}-{max_index + 1}"


def title_from_filename(path: Path) -> str:
    name = path.stem
    name = re.sub(r"[_-]+", " ", name).strip()
    return name.title()


def alt_from_filename(path: Path) -> str:
    name = path.stem
    name = re.sub(r"[_-]+", " ", name).strip()
    return name


def prompt(text: str, default: str | None = None) -> str:
    if default:
        value = input(f"{text} [{default}]: ").strip()
        return value or default
    return input(f"{text}: ").strip()


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    data_dir = root / "data"
    images_dir = root / "images"
    projects_path = data_dir / "projects.json"

    if not images_dir.exists():
        print(f"Images folder not found: {images_dir}")
        return

    projects: list[dict] = []
    if projects_path.exists():
        with projects_path.open("r", encoding="utf-8") as handle:
            payload = json.load(handle)
            projects = list(payload.get("projects", []))

    existing_images = {str(p.get("image", "")).lower() for p in projects}
    existing_ids = {str(p.get("id", "")) for p in projects}

    image_files = sorted([p for p in images_dir.iterdir() if p.is_file()])
    new_images = [p for p in image_files if f"images/{p.name}".lower() not in existing_images]

    if not new_images:
        print("No new images found.")
        return

    print("New images:")
    for idx, image in enumerate(new_images, start=1):
        print(f"  {idx}. {image.name}")

    for image in new_images:
        print("\n---")
        print(f"Image: {image.name}")
        use_it = prompt("Add this image? (y/n)", "y").lower()
        if use_it not in {"y", "yes"}:
            continue

        title = prompt("Title", title_from_filename(image))
        category = prompt("Category", "cgi")
        alt = prompt("Alt text", alt_from_filename(image))
        behance = prompt("Behance URL (optional)", "").strip()

        item_id = next_id(title, existing_ids)
        existing_ids.add(item_id)

        project = {
            "id": item_id,
            "title": title,
            "category": category,
            "image": f"images/{image.name}",
            "alt": alt,
        }
        if behance:
            project["behance"] = behance

        projects.append(project)
        existing_images.add(f"images/{image.name}".lower())
        print(f"Added {image.name} as {item_id}.")

    data_dir.mkdir(parents=True, exist_ok=True)
    with projects_path.open("w", encoding="utf-8") as handle:
        json.dump({"projects": projects}, handle, indent=2)
        handle.write("\n")

    print(f"\nSaved: {projects_path}")


if __name__ == "__main__":
    main()
