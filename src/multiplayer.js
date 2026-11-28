export class Multiplayer {
  constructor(mapId, onSnapshot, onStatus) {
    this.mapId = mapId;
    this.onSnapshot = onSnapshot;
    this.onStatus = onStatus;
    this.state = null;
    this.room = (
      new URLSearchParams(location.search).get("room") || "quarry"
    ).toLowerCase();
  }
  join(team) {
    if (this.socket && this.team === team && this.socket.readyState <= 1)
      return;
    this.leave();
    this.team = team;
    const url = new URL("/match", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("map", this.mapId);
    url.searchParams.set("room", this.room);
    const socket = new WebSocket(url);
    this.socket = socket;
    this.onStatus("Connecting…");
    socket.onopen = () => socket.send(JSON.stringify({ type: "join", team }));
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      const message = JSON.parse(data);
      if (message.type === "joined") {
        this.id = message.id;
        return;
      }
      this.state = message;
      this.received = performance.now();
      this.onSnapshot(
        message,
        message.players.find((p) => p.id === this.id),
      );
    };
    socket.onclose = (e) => {
      if (this.socket !== socket) return;
      this.state = null;
      this.id = null;
      this.onStatus(
        e.code === 1008 ? e.reason : "Disconnected · reconnecting…",
      );
      if (e.code !== 1008) this.retry = setTimeout(() => this.join(team), 1200);
    };
  }
  leave() {
    clearTimeout(this.retry);
    const old = this.socket;
    this.socket = null;
    old?.close();
    this.id = null;
    this.state = null;
  }
  get now() {
    return this.state ? this.state.now + performance.now() - this.received : 0;
  }
  send(type, data = {}) {
    if (this.state && this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(
        JSON.stringify({ ...data, type, round: this.state.round }),
      );
  }
}
