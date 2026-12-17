# Baseline before Step 4 (captured 2026-12-17 11:19)

## POST /api/coach (lost L1: 2 falls, 1 bomb KO, 1/7 bomb hits)
{"tip":"Stay away from the edge: Most knockouts are ring outs. Fight near the middle of the arena, and when you get hit near the edge, move toward the centre straight away. Knockback from a bomb is strongest when it explodes right next to you.","sources":["Stay away from the edge","Lead your throws","Dodging bombs"],"source":"playbook"}

## POST /api/director (same round)
{"settings":{"botAccuracy":0.45000000000000007,"botAggression":0.5,"botSpeed":1,"reaction":0.33999999999999997,"powerupEvery":5},"message":"Tough round. The bots ease off a little and more power-ups will drop.","source":"rules"}

## Malformed JSON
coach: HTTP 500
director: HTTP 500

## Bot trace (headless, current engine, Training Yard, 30 s per style, Rusty and Pinky invulnerable)

    rush Pinky: avg distance to Pinky 53 | {"Pinky throw":1,"Pinky punch":47,"Rusty punch":39} | decision log entries: none (engine has no decision log)
    hold distance: avg distance to Pinky 322 | {"Pinky throw":15,"Rusty punch":33} | decision log entries: none (engine has no decision log)

The current bots pick from the same five goals every 0.3 s. Nothing in the engine records why they chose an action.
