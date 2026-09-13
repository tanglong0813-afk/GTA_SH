import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Scene } from "@babylonjs/core/scene";

export interface DevelopmentScene {
  resetCamera: () => void;
  dispose: () => void;
}

export function createDevelopmentScene(canvas: HTMLCanvasElement): DevelopmentScene {
  canvas.dataset.engineReady = "false";
  if (!Engine.IsSupported) throw new Error("当前浏览器不支持 WebGL。");

  const engine = new Engine(canvas, true, { stencil: true }, true);

  try {
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.063, 0.102, 0.137, 1);

    const camera = new ArcRotateCamera(
      "development-camera",
      -Math.PI / 3,
      Math.PI / 3,
      26,
      new Vector3(0, 0.8, 0),
      scene,
    );
    camera.lowerRadiusLimit = 6;
    camera.upperRadiusLimit = 55;
    camera.lowerBetaLimit = 0.12;
    camera.upperBetaLimit = Math.PI / 2 - 0.04;
    camera.wheelDeltaPercentage = 0.01;
    camera.panningSensibility = 90;
    camera.minZ = 0.1;
    camera.maxZ = 200;
    camera.attachControl(canvas, true);
    camera.storeState();

    const light = new HemisphericLight("development-light", new Vector3(0.4, 1, 0.2), scene);
    light.intensity = 0.95;
    light.groundColor = new Color3(0.18, 0.22, 0.28);

    const floor = MeshBuilder.CreateGround("development-floor", { width: 24, height: 24 }, scene);
    const floorMaterial = new StandardMaterial("floor-material", scene);
    floorMaterial.diffuseColor = Color3.FromHexString("#172733");
    floorMaterial.specularColor = Color3.Black();
    floor.material = floorMaterial;

    const gridLines: Vector3[][] = [];
    for (let step = -12; step <= 12; step += 1) {
      if (step === 0) continue;
      gridLines.push([new Vector3(step, 0.015, -12), new Vector3(step, 0.015, 12)]);
      gridLines.push([new Vector3(-12, 0.015, step), new Vector3(12, 0.015, step)]);
    }
    const grid = MeshBuilder.CreateLineSystem("development-grid", { lines: gridLines }, scene);
    grid.color = Color3.FromHexString("#34505F");

    const axes: Array<{ name: string; from: Vector3; to: Vector3; color: string }> = [
      { name: "x", from: new Vector3(-12, 0.03, 0), to: new Vector3(12, 0.03, 0), color: "#E47D7D" },
      { name: "y", from: Vector3.Zero(), to: new Vector3(0, 6, 0), color: "#89C995" },
      { name: "z", from: new Vector3(0, 0.03, -12), to: new Vector3(0, 0.03, 12), color: "#75ADE0" },
    ];
    for (const axis of axes) {
      const line = MeshBuilder.CreateLines(`axis-${axis.name}`, { points: [axis.from, axis.to] }, scene);
      line.color = Color3.FromHexString(axis.color);
    }

    const objectMaterial = new StandardMaterial("validation-material", scene);
    objectMaterial.diffuseColor = Color3.FromHexString("#81C8BD");
    objectMaterial.specularColor = new Color3(0.1, 0.1, 0.1);

    const cube = MeshBuilder.CreateBox("validation-cube", { size: 2 }, scene);
    cube.position.set(-3, 1, 1);
    cube.material = objectMaterial;

    const sphere = MeshBuilder.CreateSphere("validation-sphere", { diameter: 2, segments: 24 }, scene);
    sphere.position.set(1, 1, 2.5);
    sphere.material = objectMaterial;

    const cone = MeshBuilder.CreateCylinder(
      "validation-cone",
      { height: 2.6, diameterTop: 0, diameterBottom: 2, tessellation: 32 },
      scene,
    );
    cone.position.set(3, 1.3, -1.5);
    cone.material = objectMaterial;

    const resize = () => engine.resize();
    window.addEventListener("resize", resize);
    scene.onAfterRenderObservable.addOnce(() => {
      canvas.dataset.engineReady = "true";
    });
    engine.runRenderLoop(() => scene.render());

    let disposed = false;
    return {
      resetCamera: () => {
        if (!disposed) camera.restoreState();
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        canvas.dataset.engineReady = "false";
        window.removeEventListener("resize", resize);
        engine.stopRenderLoop();
        camera.detachControl();
        scene.dispose();
        engine.dispose();
      },
    };
  } catch (error) {
    engine.dispose();
    throw error;
  }
}
