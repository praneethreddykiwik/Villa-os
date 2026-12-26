"use client";

import { ShaderGradient, ShaderGradientCanvas } from "@shadergradient/react";

/**
 * Its own file because the package exports only an ESM entry: naming it
 * directly in next/dynamic resolves it as CommonJS and breaks the production
 * build, though not the dev server.
 */
export default function SkyShader() {
  return (
    <ShaderGradientCanvas style={{ position: "absolute", inset: 0 }} pointerEvents="none" pixelDensity={1} fov={45} lazyLoad>
      {/* lightType "3d", never "env": env fetches an HDR file from a
          third-party host, which this app's CSP refuses. */}
      <ShaderGradient
        control="props"
        type="waterPlane"
        animate="on"
        uSpeed={0.08}
        uStrength={1.4}
        uDensity={1.1}
        uFrequency={5.5}
        positionX={0}
        positionY={0}
        positionZ={0}
        rotationX={0}
        rotationY={0}
        rotationZ={90}
        color1="#2b7391"
        color2="#174a63"
        color3="#d9b98a"
        cAzimuthAngle={180}
        cPolarAngle={90}
        cDistance={2.4}
        cameraZoom={1}
        lightType="3d"
        brightness={1.1}
        reflection={0.1}
        grain="off"
      />
    </ShaderGradientCanvas>
  );
}
