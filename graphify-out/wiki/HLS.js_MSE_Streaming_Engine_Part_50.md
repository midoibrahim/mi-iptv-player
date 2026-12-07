# HLS.js MSE Streaming Engine (Part 50)

> 8 nodes · cohesion 0.39

## Key Concepts

- **service.js** (10 connections) — `IPTVService/service.js`
- **ref_http** (5 connections)
- **log()** (4 connections) — `IPTVService/service.js`
- **ensureServer()** (3 connections) — `IPTVService/service.js`
- **shutdownServer()** (3 connections) — `IPTVService/service.js`
- **keepAlive()** (2 connections) — `IPTVService/service.js`
- **IMPORTANT: webOS 3.x ships Node 0.12 -> this file must stay plain ES5** (1 connections) — `IPTVService/service.js`
- **ref_webos_service** (1 connections)

## Relationships

- [Community 36](Community_36.md) (2 shared connections)
- [Community 13](Community_13.md) (1 shared connections)
- [main.js & { app, BrowserWindow, ...](main.js_&_{_app,_BrowserWindow,_.md) (1 shared connections)
- [HLS.js MSE Streaming Engine (Part 3)](HLS.js_MSE_Streaming_Engine_Part_3.md) (1 shared connections)
- [HLS.js MSE Streaming Engine (Part 49)](HLS.js_MSE_Streaming_Engine_Part_49.md) (1 shared connections)
- [webOS Background Luna Service](webOS_Background_Luna_Service.md) (1 shared connections)

## Source Files

- `IPTVService/service.js`

## Audit Trail

- EXTRACTED: 17 (94%)
- INFERRED: 1 (6%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*