import {defineConfig} from 'vite';

export default defineConfig({
  server:{host:'127.0.0.1',port:5173,strictPort:true},
  preview:{host:'127.0.0.1',port:4173,strictPort:true},
  optimizeDeps:{
    entries:['src/main.ts'],
    // Include the new deep imports before the first page request. Otherwise a
    // v0.2 optimizer cache discovers these mid-load and invalidates active URLs.
    include:[
      '@babylonjs/loaders/glTF',
      '@babylonjs/core/Loading/sceneLoader',
      '@babylonjs/core/Engines/constants',
      '@babylonjs/core/Layers/layer',
      '@babylonjs/core/Materials/PBR/pbrMaterial',
      '@babylonjs/core/Materials/Textures/rawCubeTexture',
      '@babylonjs/core/Materials/Textures/rawTexture',
      '@babylonjs/core/Materials/Textures/texture',
      '@babylonjs/core/Materials/Textures/baseTexture.polynomial',
      '@babylonjs/core/Maths/sphericalPolynomial',
      '@babylonjs/core/Materials/fresnelParameters',
      '@babylonjs/core/Meshes/thinInstanceMesh',
      '@babylonjs/core/Engines/constants.js',
      '@babylonjs/core/Materials/standardMaterial.js',
      '@babylonjs/core/Materials/Textures/rawTexture.js',
      '@babylonjs/core/Materials/Textures/texture.js',
      '@babylonjs/core/Maths/math.color.js',
      '@babylonjs/core/Maths/math.vector.js',
      '@babylonjs/core/Meshes/mesh.js',
      '@babylonjs/core/Meshes/meshBuilder.js',
      '@babylonjs/core/Meshes/transformNode.js',
      '@babylonjs/core/Meshes/mesh.vertexData.js',
      '@babylonjs/core/Meshes/thinInstanceMesh.js',
    ],
  },
});
