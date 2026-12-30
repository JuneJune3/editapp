/** Short how-tos for the effects people ask for most, using the editor's own tools. */
export const GUIDES: { name: string; steps: string[] }[] = [
  {
    name: 'Remove a background',
    steps: [
      'Open your photo and choose Select › Subject.',
      'Choose Select › Select and Mask. Brush over hair or fur with the hair brush, and check the edge on black and on white.',
      'Set Output to “Layer mask” and press OK.',
      'Put a new picture or a color on a layer underneath.',
    ],
  },
  {
    name: 'Smooth skin, keep texture',
    steps: [
      'Press Ctrl+J to copy the photo to a new layer.',
      'With the Spot Healing Brush (J), dab each blemish away.',
      'Choose Filter › Skin Smoothing and stop while pores still show.',
      'Alt+click the mask button to add a black mask, then paint with white over the skin only. Keep eyes, brows, lips and hair sharp.',
      'Lower the layer’s opacity until it looks natural.',
    ],
  },
  {
    name: 'Neon text',
    steps: [
      'Start with a dark photo or wall. Type your word with a round, thin font.',
      'Open Layer › Layer Style and add an Inner Glow in white and an Outer Glow in your color with Spread low and Size around 40.',
      'Add a second, bigger glow: right click › Convert to Smart Object, then another Outer Glow.',
      'Make a new layer under the text, paint your color with a big soft brush and set its blend mode to Screen.',
      'Add a small, blurred copy of the text in the same color below it for the light on the wall.',
    ],
  },
  {
    name: 'Shattered glass portrait',
    steps: [
      'Cut out the person onto their own layer over a dark background.',
      'Copy that layer. On the copy use Filter › Push & Reshape and drag one side far out.',
      'Add a black mask to the stretched copy and a white mask to the normal one.',
      'Pick a brush from the Glass set. Paint white on the stretched layer’s mask and black on the normal one along that side.',
      'Turn the brush and change its size as you go. Add a few shards on a new layer with a Bevel & Emboss style.',
    ],
  },
  {
    name: 'Double exposure',
    steps: [
      'Cut out a portrait and place it on a light background.',
      'Place a forest, city or sky photo on top and clip it to the portrait with Alt+Ctrl+G.',
      'Set the top photo to Screen or Lighten.',
      'Add a mask to it and paint with black over the face so the eyes and mouth stay clear.',
      'Finish with a Gradient Map or Color Lookup on top to tie the colors together.',
    ],
  },
  {
    name: 'Glitch',
    steps: [
      'Copy the photo twice (Ctrl+J).',
      'Double-click the top copy, and under Blending Options switch off the R channel. Move the layer a few pixels sideways.',
      'On the other copy switch off G and B, and move it the other way.',
      'Select thin strips with the Rectangular Marquee and slide them with the Move Tool.',
      'Add Filter › Stylize › Scan Lines on top. Filter › Stylize › Glitch does all of it at once.',
    ],
  },
  {
    name: 'Comic book look',
    steps: [
      'Raise the contrast a little with Curves.',
      'Run Filter › Filter Gallery › Artistic › Poster Edges.',
      'Copy the layer and run Filter › Pixelate › Color Halftone on it. Set it to Multiply at about 30%.',
      'Add a white Stroke around the person, a black frame, and a speech bubble from the Custom Shape Tool.',
    ],
  },
  {
    name: 'Blur the background',
    steps: [
      'Choose Select › Subject and press Ctrl+J to put the person on their own layer.',
      'On the layer below, select the person again, grow the selection by 10 px and use Edit › Content-Aware Fill so no halo is left.',
      'Run Filter › Blur › Lens Blur on that layer.',
      'Add a gradient to its mask so the ground gets softer the further away it is.',
    ],
  },
  {
    name: 'Text made from a photo',
    steps: [
      'Type big, bold text. Put your photo on the layer above it.',
      'Press Alt+Ctrl+G to clip the photo to the letters.',
      'Move and resize the photo until the best part shows.',
      'Double-click the text layer and add a soft Drop Shadow and Inner Shadow.',
    ],
  },
  {
    name: 'Watercolor portrait',
    steps: [
      'Cut out the portrait on a white page.',
      'Run Filter Gallery › Artistic › Watercolor, and add Paper from the texture filters.',
      'Add a black mask, pick a brush from the Watercolor set and paint the picture back in with white, one splash at a time.',
      'Let the edges stay loose. Add splatter in colors picked from the face.',
    ],
  },
]
