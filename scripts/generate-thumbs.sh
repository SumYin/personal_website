#!/bin/bash
# generate-thumbs.sh
# Generates optimized WebP thumbnails from high-resolution originals.
# Prerequisites: cwebp (brew install webp), sips (built into macOS)
#
# Usage: Run from the repository root:
#   bash scripts/generate-thumbs.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGES_DIR="$REPO_ROOT/images"
THUMB_DIR="$IMAGES_DIR/thumbs"
THUMB_WIDTH=1600
QUALITY=82

echo "=== Thumbnail Generator ==="
echo "Source:  $IMAGES_DIR"
echo "Output:  $THUMB_DIR"
echo "Width:   ${THUMB_WIDTH}px"
echo "Quality: $QUALITY"
echo ""

mkdir -p "$THUMB_DIR"

count=0
skipped=0

for img in "$IMAGES_DIR"/*.png "$IMAGES_DIR"/*.jpg "$IMAGES_DIR"/*.JPG "$IMAGES_DIR"/*.jpeg; do
    # Skip if glob didn't match anything
    [ -f "$img" ] || continue

    filename="$(basename "$img")"
    name="${filename%.*}"
    output="$THUMB_DIR/${name}.webp"

    # Skip if thumbnail already exists and is newer than source
    if [ -f "$output" ] && [ "$output" -nt "$img" ]; then
        echo "SKIP (up to date): $filename"
        skipped=$((skipped + 1))
        continue
    fi

    echo "CONVERT: $filename → thumbs/${name}.webp"

    # Resize with sips (macOS built-in), then convert to WebP with cwebp
    tmp="/tmp/thumb_${name}.png"
    sips --resampleWidth "$THUMB_WIDTH" "$img" --out "$tmp" >/dev/null 2>&1
    cwebp -q "$QUALITY" "$tmp" -o "$output" >/dev/null 2>&1
    rm -f "$tmp"

    count=$((count + 1))
done

echo ""
echo "=== Complete ==="
echo "Converted: $count files"
echo "Skipped:   $skipped files (already up to date)"
echo ""

# Report sizes
echo "Original images (including thumbs dir):"
du -sh "$IMAGES_DIR" | awk '{print "  " $1 " total"}'
echo ""
echo "Thumbnails:"
du -sh "$THUMB_DIR" | awk '{print "  " $1 " total"}'
echo ""

# List individual thumbnail sizes
echo "Individual thumbnails:"
for thumb in "$THUMB_DIR"/*.webp; do
    [ -f "$thumb" ] || continue
    size=$(du -h "$thumb" | awk '{print $1}')
    printf "  %-40s %s\n" "$(basename "$thumb")" "$size"
done
