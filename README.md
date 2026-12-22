# Kaiju Body Cam

Stand in front of your webcam and become a giant kaiju. Your punches, stomps, leans and roars drive the monster through a neon city.

**Play it in Chrome:** https://davidcbradleyjr.github.io/kaiju-body-cam/

## Run it on your own computer

Needs Node 20.19 or newer (Node 22 recommended) and Chrome.

```
npm install
npm run dev
```

Open the address it prints (normally http://localhost:5173) and press **Use my webcam**. The first run downloads the pose model (about 9 MB) if it is not already in `public/mediapipe`. The webcam picture is processed on your own computer and never leaves it, in the hosted version too.

`npm run build` makes a production copy in `dist`, and `npm run preview` serves it.

## Set up the shot

- Step back until your head, hands and knees are all in frame. Stomps need your knees, and your ankles help.
- Stand still with your arms down for two seconds while the ring fills. Press **N** to do it again after moving the camera.
- Face the camera and light yourself from the front.
- To plough down the street, step closer and hold both arms out.
- Leave room for one step forward. If the kaiju walks when you don't want it to, step back or press **N** where you're standing.
- Punch slightly across or outward. A jab aimed straight at the lens barely moves in the picture, so it is the hardest punch to read.
- Press **G** for the control check: large webcam view, skeleton, live meters, detected actions, sensitivity slider, frame rate and slowest 1%.

## Moves

| Body | Key | Result |
| --- | --- | --- |
| Punch, left or right | J / K | Smashes a tower on that side |
| Hold an arm out, to the side or toward the camera | Q / E | Tears through every building it touches |
| Lift a knee and drop it | Space | Cracks the street |
| Tilt your shoulders | A / D | The kaiju leans |
| Both arms up | R | Roar |
| Take one step closer to the camera, or march on the spot | W | Walks forward. Step back to stop |

## Filming keys

| Key | |
| --- | --- |
| V | 15 second scripted shot |
| C | Cinematic camera |
| X | Slow motion |
| H | Hide everything except the picture-in-picture and city |
| P / I | Skeleton on or off / picture-in-picture on or off |
| T | New city |
| M | Shout into the microphone to roar |
| F | Full screen |
| [ ] | Sensitivity |
| ? | All keys |

## Use your own kaiju

Put a rigged model at `public/models/kaiju.glb`. It needs clips whose names contain idle, punch_left, punch_right, stomp and roar; walk is optional. If the file or any required clip is missing, the built-in kaiju is used and nothing is requested. The dev server notices when you add or remove the file. For a production copy, build again.

## If something is off

- Add `?cpu` to the address if pose tracking will not start on the graphics card.
- Add `?scale=0.8` to fix the render resolution at 80%. Without it, the game lowers resolution by itself when it falls below 54 fps.
- On a PC with two graphics chips, Chrome must use the fast one: check `chrome://gpu`, and in Windows Graphics settings set Chrome to High performance.
