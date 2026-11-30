# Generated artwork and OpenToonz

This local spike makes a short cartoon from a story brief, shared character poses, a background, and a prop. Mina is a new character drawn for this example. The renderer reads a storyboard and references artwork IDs without a Mina-specific branch.

## Run the saved storyboard

Use the OpenToonz settings in the [worker guide](../../../apps/worker/README.md#opentoonz-story-rendering) and run these commands from the repository root. The output directory must be new.

```sh
npm run build --workspace @sketchtalk/worker
node --env-file=apps/worker/.env.worker.local samples/render-spikes/generated-art/render.mjs \
  samples/render-spikes/generated-art/storyboard.json /private/tmp/mina-lantern-demo
```

Open `preview.mp4` to see the silent two-shot test. Each shot folder includes a native `scenes/Shot.tnz` file and its drawing levels. Keep the shot folder together when opening it in OpenToonz. The exposure sheet uses separate columns for the setting, light and shadow, prop, and character. During the reach, the lantern stays at a fixed coordinate. Once it attaches, the prop follows the annotated paw position and sways about its handle.

## Plan artwork for another brief

The experimental Gemini command produces a structured art list for two shots with one shared character and prop. It uses the server-side `GEMINI_API_KEY`. The final flag authorizes one provider request that may consume quota. The reference video used the saved local storyboard and no Gemini request.

```sh
node --env-file=.env.api.local samples/render-spikes/generated-art/plan.mjs \
  samples/render-spikes/generated-art/brief.txt --confirm-provider-request
```

Generate the listed art with an image tool and place the PNGs beside the storyboard in `assets/`. Set each crop and anchor in the storyboard, then enter the shot timings. Crops use source-image pixels. A pose's origin is relative to its crop and defines where the pose sits in the frame. Grip coordinates are also relative to the crop. The prop's origin marks where it attaches. Pose changes happen on their keyframes and position, angle, and scale interpolate between keys. A shot can attach a prop only when its initial grip and prop positions are close enough.

The current checkpoint covers two-shot planning, reusable artwork, manually annotated motion, native compositing, and MP4 export. Image requests from the app, automatic anchor placement, and storyboard review in the dashboard are future integration work.

## Image prompts

The built-in imagegen tool generated all three PNGs. The renderer reads the two cutouts with their original alpha channels.

**Character sheet · `assets/mina-sheet.png`**

> Use case: illustration-story. Asset type: production sprite sheet, one image with four frames in an aligned two by two grid. A charming rust-orange red panda named Mina with cream cheek patches, dark charcoal-brown paws, a scalloped teal scarf, and exactly one long striped red panda tail. Same character size, outfit, colors and head shape in all four poses. Children’s 2D animated short, clean dark outlines, soft painted color, warm reflected light. Each quadrant has a complete isolated cutout with ample clear transparent gutters and no overlapping objects. Within each quadrant, the red panda faces screen right in three-quarter side view, wears the teal scarf, and has feet on the same baseline. Top left: standing, looking curiously at something low to her right, right forepaw down. Top right: planted feet, leans forward and reaches her right forepaw forward and down, clearly visible at far right. Bottom left: standing upright and holding right forepaw in front of chest, closed paw extends to right, curled as if gripping an invisible ring. Bottom right: same holding posture and paw location as bottom left, ears perked, smiling with wide bright eyes in delight. Four fully separate cells. No props or lantern, no shadows beneath characters, no ground, no background, no text or guide lines. True alpha transparency.

**Prop · `assets/lantern.png`**

> Use case: illustration-story. Asset type: single isolated prop with actual alpha transparency for a painted children’s 2D cartoon short. A small antique brass camping lantern with one clearly separated circular carry ring at the very top, warm amber glass panels, a visible tiny golden flame, and a flattened base. Painted use of dark plum outlines, soft muted brass and warm amber. Front three-quarter view, upright, entire object centered with transparent margins. The handle ring is easy for an animated character to grip. Crisp cutout, no outer glow, no shadow, no background, no other objects or text.

**Setting · `assets/arch-background.png`**

> Use case: illustration-story. Asset type: full-bleed 16:9 landscape animation background, empty set, a mossy woodland stone arch at twilight. Children’s hand-painted 2D cartoon style, deep indigo-teal atmosphere with visible violet distant trees, muted lavender stonework and woodland greens. Space for a red panda and a lantern in front, ground plane begins around 66 percent down the image. Keep the central foreground clear from x=30% to x=78%, flat and gently lit. Arch on right half behind the action, cool soft moonbeams through the opening. Woodland foliage at sides, calm composition, simple shapes with soft painted texture. No characters, no lights in foreground, no lantern, no lettering.
