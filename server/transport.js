import { WebSocketServer, WebSocket } from "ws";
import { getMap } from "../src/maps.js";
import { Match } from "./match.js";

import { BotSquad } from "./bot-squad.js";

export function attachMatchServer(httpServer) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  const rooms = new Map();
  httpServer.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname !== "/match") return;
    const key = url.searchParams.get("room") ?? "quarry";
    if (!/^[a-z0-9-]{1,40}$/i.test(key)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.mapId = getMap(url.searchParams.get("map")).id;
      ws.solo = key.toLowerCase() === "solo-four";
      ws.roomKey = ws.solo ? Symbol("solo") : ws.mapId + "/" + key.toLowerCase();
      ws.isAlive = true;
      sockets.emit("connection", ws);
    });
  });
  sockets.on("connection", (ws) => {
    let room,
      player,
      quota = 0,
      since = Date.now();
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => {
      ws.isAlive = true;
    });
    ws.on("message", (raw) => {
      const now = Date.now();
      if (now - since >= 1000) {
        since = now;
        quota = 0;
      }
      if (++quota > 100) return;
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (!m || typeof m !== "object") return;
      if (m.type === "join" && !player) {
        room = rooms.get(ws.roomKey) ?? new Match(ws.mapId);
        player = room.join(m.team, now);
        if (!player) {
          ws.close(1008, "Room full or team unavailable");
          return;
        }
        if (ws.solo) room.squad = new BotSquad(room, player, now);
        rooms.set(ws.roomKey, room);
        ws.room = room;
        ws.send(JSON.stringify({ type: "joined", id: player.id }));
        return;
      }
      if (!player || m.round !== room.round) return;
      if (m.type === "pose") room.pose(player, m, now);
      if (m.type === "attack") room.attack(player, m, now);
      if (m.type === "grenade") room.throw(player, now);
    });
    ws.on("close", () => {
      if (!player) return;
      room.leave(player, Date.now());
      if (ws.solo || !room.players.size) rooms.delete(ws.roomKey);
    });
  });
  let ticks = 0;
  const timer = setInterval(() => {
    const now = Date.now(),
      snapshots = new Map();
    for (const r of rooms.values()) {
      r.tick(now);
      r.squad?.update(r, now);
      snapshots.set(r, JSON.stringify(r.snapshot(now)));
    }
    ticks++;
    for (const s of sockets.clients) {
      if (ticks % 200 === 0) {
        if (!s.isAlive) {
          s.terminate();
          continue;
        }
        s.isAlive = false;
        s.ping();
      }
      if (s.room && s.readyState === WebSocket.OPEN && s.bufferedAmount < 16384)
        s.send(snapshots.get(s.room));
    }
  }, 50);
  timer.unref();
  httpServer.once("close", () => {
    clearInterval(timer);
    for (const s of sockets.clients) s.terminate();
    sockets.close();
  });
}
