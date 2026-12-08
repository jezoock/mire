// Remplaçant (alias de construction) de `webrtc-polyfill` (et de son module natif `node-datachannel`) : pas de WebRTC
// dans le processus principal de Mire. `simple-peer` le détecte (`WEBRTC_SUPPORT = false`) et WebTorrent n'ouvre que
// des connexions TCP et la DHT, comme les clients de bureau.
export const RTCPeerConnection = undefined;
export const RTCSessionDescription = undefined;
export const RTCIceCandidate = undefined;
export default {};
