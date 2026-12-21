# LabTouch1: the lab touchscreen

LabTouch1 is a Raspberry Pi with a 7" 800×480 touchscreen in the lab. It runs Chromium in kiosk mode (cage, autologin on tty1) and shows one page: this console's `lab-touch` layout, served by rackmain1.

```
http://rackmain1:3098/console/index.html?layout=lab-touch
```

Set that URL in `/etc/labtouch/kiosk.env` (`KIOSK_URL=...`) on LabTouch1 and run `sudo systemctl restart getty@tty1`.

## Pages

| Page | Panels | Feeds |
| --- | --- | --- |
| HOME | Clock, date, outdoor temperature; tiles for expected printer feed coverage, machines, network (tap to open the page) | `/printers-data`, `/node-status-data`, `/lab-node-data`, `/api/weather` |
| PRINTERS | X1C, H2C, P2S, R1 Laser awaiting setup, Form Studio 1 arriving, and H3C awaiting setup; any additional feed devices follow; tap for one device at a time | `/printers-data/current.json` (AP3X-PRINTERS-1) |
| CAMERAS | X1C, H2C, P2S, H3C, and future R1 and Form Studio 1 slots; still frames every 3 s; tap a camera for WATCH LIVE, TV focus, and TV music controls | rackmain1's go2rtc: `/go2rtc/api/frame.jpeg?src=lab_*`, `/go2rtc/stream.html?src=lab_*`; LabPi1 TV state at `100.75.103.34:8792` |
| CLIMATE | Outside conditions and 7-day forecast; lab temperature, HVAC, and lights reserved | `/api/weather`, `/local-ops-data/current.geojson` (map center for the NWS forecast) |
| NETWORK | LabPi1 throughput (10 minutes), interfaces, health, and every machine | `/lab-node-data/current.json` (AP3X-LAB-NODE-1), `/node-status-data` |

After two minutes without a touch the screen returns to HOME. A live video view closes itself after ten minutes.

The currently reporting printer roster is X1C, H2C, and P2S. A tracked device without telemetry says **NOT IN FEED**; a device explicitly reported as offline by the collector says **OFFLINE**. R1 and H3C show **SETUP** until connected, and Form Studio 1 shows **ARRIVING**. HOME counts feed coverage among the three active printers; pending slots do not reduce that count. Additional feed devices appear after the roster. Placeholders do not count as active, offline, or error devices.

## Nothing sensitive on the screen

LabTouch1 holds no credentials. It reads the same read-only, same-origin feeds as the walls. Printer access codes stay in LabPi1's private `go2rtc.env`; the console only loads frames and go2rtc's player page through rackmain1.

## Cameras

H2C and P2S are on the lab LAN, which rackmain1 can't reach directly. X1C remains on the old network. H3C is on the garage network. X1C and H3C reach LabPi1 through separate, peer-restricted rackmain1 TCP bridges:

1. go2rtc on LabPi1 relays available printer cameras and serves RTSP on its Tailscale address only.
2. rackmain1's go2rtc subscribes to `lab_x1c`, `lab_h2c`, and `lab_p2s` from LabPi1 over Tailscale. H3C uses the `lab_h3c_webcam` slot when its relay is available. R1 and Form Studio 1 have future webcam slots.
3. The console asks rackmain1's go2rtc (already proxied at `/go2rtc/`) for frames and the live player.

X1C, H2C, P2S, and H3C return nonempty JPEG frames through rackmain1. An unavailable source shows WAITING FOR A FRAME until its relay and camera are ready.

In the X1C, H2C, P2S, and H3C camera detail view, **SHOW ON TV? YES** expands that camera on LabPi1's HDMI page and **NO** returns the TV to its grid. The console sends the selected camera ID to LabPi1's tailnet-only focus service at `100.75.103.34:8792`. It displays the confirmed state or an error; it does not retry a failed command automatically. The TV page polls the service and keeps playing LoFi Tokyo while the selected camera changes. The control is visible only in the live LabTouch layout, not demo mode.

The same camera detail has **LOFI TOKYO · TV** controls. **PLAY** starts or retries music on LabPi1's HDMI player, **PAUSE** stops it, and **VOL − / VOL +** adjust the TV volume in ten-percent steps. These buttons update the tailnet-only TV state service; the displayed status confirms the requested state, while audible output can only be checked after HDMI is connected. A failed command shows an error and waits for another tap. The Pi needs no keyboard or mouse for music control.

The optional Wyze Lab Cam relay remains available separately on LabPi1 if that camera is installed. It is not part of the current six-printer camera roster.

## Climate and lights

No lab sensors, HVAC, or lights are connected yet. The CLIMATE page shows outdoor conditions and marks the other three slots NOT LINKED, with what each needs. Once hardware is chosen (Home Assistant is the simplest single integration for all three), the lab-climate module gains a feed and real controls.
