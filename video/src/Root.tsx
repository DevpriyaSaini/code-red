import React from "react";
import { Composition } from "remotion";
import { FPS, SwiftGridVideo, TOTAL } from "./Video";
export const Root: React.FC = () => (
  <Composition id="SwiftGrid" component={SwiftGridVideo} durationInFrames={Math.ceil(TOTAL * FPS)} fps={FPS} width={1920} height={1080} />
);
