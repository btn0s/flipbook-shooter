// Sample the owned Quaternius UAL1 in-place clips. Only joint locations are used.
import fs from "node:fs";
import {AnimationMixer, Vector3} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

const [, , source, output] = process.argv;
const glb = fs.readFileSync(source);
const length = glb.readUInt32LE(12);
const doc = JSON.parse(glb.subarray(20, 20 + length).toString());
for (const node of doc.nodes) { delete node.mesh; delete node.skin; }
delete doc.meshes; delete doc.skins;
const data = glb.subarray(28 + length);
doc.buffers[0].uri = 'data:application/octet-stream;base64,' + data.toString('base64');
globalThis.ProgressEvent ??= class { constructor(type, fields) { Object.assign(this, fields, {type}); } };
const {scene, animations} = await new GLTFLoader().parseAsync(JSON.stringify(doc), "");
const samples = 8;
const clips = {
  walk: "Walk_Loop", jog: "Jog_Fwd_Loop", sprint: "Sprint_Loop",
  left: "Jog_Left_Loop", right: "Jog_Right_Loop", back: "Jog_Bwd_Loop",
  crouch: "Crouch_Fwd_Loop", crouchLeft: "Crouch_Left_Loop",
  crouchRight: "Crouch_Right_Loop", crouchBack: "Crouch_Bwd_Loop",
};
const joints = ["pelvis", "thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r", "neck_01",
  "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r"];
const bones = joints.map(name => {
  const bone = scene.getObjectByName(name);
  if (!bone) throw Error("Missing joint " + name);
  return bone;
});
const motion = {};
for (const [id, name] of Object.entries(clips)) {
  const clip = animations.find(c => c.name === name);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  motion[id] = Array.from({length:samples}, (_, i) => {
    // Frame zero begins the left-foot contact, including in backward travel.
    const phase = (i / samples + (id === "back" || id === "crouchBack" ? 0.5 : 0)) % 1;
    mixer.setTime(phase * clip.duration);
    scene.updateMatrixWorld(true);
    return bones.map(b => b.getWorldPosition(new Vector3()).toArray().map(v=>+v.toFixed(5)));
  });
  mixer.stopAllAction();
}
fs.writeFileSync(output, JSON.stringify({source:"Quaternius Universal Animation Library 1",clips,joints,motion})+'\n');
