`build_models.py` makes all six products from `sizes.json`: every outline, bend and thickness is a number in millimetres. No outside model is used.

`npm run models` runs Blender without a window, packs the result and checks it (at most 300 KB and 60,000 triangles for each model, no validator error). File names hold a fingerprint, so browsers can keep them for ever.
