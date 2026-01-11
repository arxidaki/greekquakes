# Greek Seismic Stations Live

Static page that queries regional FDSN services for Greek stations, verifies live data availability, and renders a recent waveform snapshot.

## How it works

- Station list: `fdsnws/station/1/query` with `format=text` and `level=station`.
- Live check: short `fdsnws/dataselect/1/query` request for the last few minutes.
- Waveforms: downloads miniSEED and decodes with SeisPlotJS for a quick canvas plot.

## Notes

- Some FDSN servers do not enable CORS. Use the optional proxy field if you hit CORS errors.
- Default network is `HL` (Hellenic network). Update if you want to query more.

Open `index.html` in a browser to run locally.