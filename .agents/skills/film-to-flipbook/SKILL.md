---
name: film-to-flipbook
description: Turn filmed first-person poses into registered transparent stop-motion game sprites, review per-frame imgen edits against the footage, and pack approved loops for the Field Tape controller.
---

# Film to flipbook

Work on one action from selection through in-game playback. Keep the source exposure as the authority for the silhouette, hand placement, perspective and screen position. Every displayed frame must correspond to a photographed exposure. Use hard cuts throughout playback and transitions. Never manufacture blend frames, morphs, mirrored poses or motion by tweening the cutout.

## Select and edit

1. Choose the complete action, including settled poses at both ends. Record the creator, video URL, source timestamps, frame numbers and sample rate. The 1911 study in `art/reload-study/idle-to-idle/exposures.json` contains 40 exposures from Python’s footage beginning at 37.40 s, sampled at 15 fps.
2. To reduce the frame rate, select by timestamp and hold each selected exposure for its new interval. For the approved 5 fps reload, keep exposures 01, 04, 07 and every third exposure through 40. This preserves the action's pace to the nearest hold.
3. For an appearance edit, use the local imgen CLI. Send the actual photographed frame as the source for **each** exposure. Keep framing, canvas and edit intent consistent. Record the model, prompt, job ID and source number. The study used `gemini-3.1-flash-image`. A working prompt for the glove treatment was:

   ```sh
   imgen edit --model gemini-3.1-flash-image --source source/08.jpg \
     'Tint only the existing glove fabric olive green, preserving the photograph pixel for pixel everywhere else.'
   ```

4. Compare every raw edit beside its own source at the same scale. Inspect fingertips, grip, slide, highlights and sleeve edges. Play the cuts at target speed to catch frame-to-frame pops. In this study, raw edits invented hand geometry. The accepted repair transferred the edited olive color through a mask of the original glove fabric and retained the photograph’s geometry, lighting and surrounding pixels. Keep raw edits separate from accepted composites.

## Remove the background

Build the matte on the original full-resolution exposure. Seed foreground and background using the colors in that take. For this blue-sky take, GrabCut used definite sky samples and dark foreground samples, then kept connected silhouettes reaching the lower frame edge. Check dark blue reflections on the slide and the spaces between fingers. Adjust seeds for takes with different backgrounds or detached foreground parts.

Use erosion and dilation of the coarse mask to identify an uncertain edge band. Estimate fractional alpha there from nearby foreground and background colors. Downsample alpha to the registered output canvas, remove the estimated sky color from partially transparent pixels, and apply the matte to the approved RGB composite. Review each cutout over both dark and light grounds. Keep the original screen coordinates when cropping for an atlas.

## Author and verify playback

The accepted masters in `art/reload-study/qa/` are lossless transparent animated WebPs on a 960 × 540 canvas. The masters use 200 ms holds. The live reload retimes the same 14 poses to 2.10 seconds using the middle cut in `art/reload-study/qa/reload-holds.html`. Its per-pose holds are recorded on a 30 fps timeline in the packer.

| Clip | Original exposure order | Exit |
| --- | --- | --- |
| Idle | 40, 39, 38, 37, 36, 37, 38, 39 | Wrap to 40 |
| Fire | 04, 40 | Repeat on held input or return to idle |
| Reload | 01, 04, 07, …, 37, 40 | Finish the last hold and return to idle |

Idle ping-pongs through actual settled poses and shows each turnaround once. Fire uses the first slide-back exposure in the 5 fps reload selection. Exposure 40 is the shared settled pose.

From the project root, run `python tools/pack_flipbooks.py` with Pillow installed to rebuild the runtime atlas and clip manifest from the three masters. The packer preserves each frame’s source-canvas offset. Check decoded atlas frames against the masters for order, exact alpha and RGB wherever alpha is nonzero. Verify live durations against the approved timing sheet. In the controller, check a single tap, sustained fire, release, and a reload requested during fire. The animation clock selects one atlas cell at a time, independent of the world render rate.

In Field Tape, walking and sprinting share the photographed hip loop. Camera turn lag, stride and landing motion are a separate presentation transform applied to the entire plate and its effect sockets. Fade this transform to zero for settled ADS. Weapon swaps use photographed draw exposures in opposite orders, with a clear frame at the handoff.

## Apply the gritty retro treatment

Load the registered photographic atlas through `WeaponFilm`. Its retro shader samples two-pixel blocks in source-canvas coordinates, keeps the photographed alpha, and maps colors to the selected team's inks before range lighting. Tune the wood, skin, cloth and steel swatches in `src/retro-palettes.json`. Keep each team ramp in correspondence with the base ramp. Check both teams on the shared knife or grenade, then check sights, reload hands, sun and shade. Press **V** to compare against the photograph on the running animation.

## Historical M4 paintover study

Start with one clip. Crop all its photographs to one shared rectangle, keeping their relative motion. Submit an individual `imgen edit` job for each distinct photograph. Pass that pose as the first reference. Once the first edit establishes the look, pass it as a second reference for palette and paint treatment. Keep the exact prompts, reference paths and raw outputs. The M4 example lives in `art/m4-style-study/gritty-pixels/jobs.json`.

Inspect source, raw edit and packed result side by side on each exposure. For the M4, check the watch, rear sight opening and sleeve boundary. When an edit changes a detail, register the accepted paint to that exposure's photograph and restore the detail from its source. For pixel art, reuse one palette and pixel grid across the clip. Keep the original alpha, atlas placement and hold durations. Scrub each frame over light and dark backgrounds, then play the entire ping-pong at game speed to check for shimmer at the turnarounds.

Run `python tools/pack_m4_idle_style.py` with Pillow, NumPy and OpenCV installed to rebuild the M4 variant and comparison board. Bind variant frames to the clip as well as the frame index, since other actions can share a photographed pose. Review the study at `/review/m4-idle/`.

For the cel style, use `python tools/pack_m4_idle_style.py cel-shaded`. The imgen study supplies a palette. Each source pixel's color and luminance select its paint tone, keeping internal details at their filmed coordinates. Pause each exposure and wipe the photograph across the packed sprite to inspect the rail teeth, sight base and watch bezel as well as the outer matte.
