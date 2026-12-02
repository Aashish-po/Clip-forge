import { ClipPreview } from "./StylePanel";
import type { ClipLook } from "../lib/look";
import { lookOf } from "../lib/look";

interface ClipStageProps {
  look: ClipLook["look"];
  cover?: string;
  words?: string;
}

export default function ClipStage({
  look,
  cover,
  words = "Make every moment count",
}: ClipStageProps) {
  const clip = lookOf(null);
  clip.look = look;
  return <ClipPreview look={clip} cover={cover} words={words} />;
}
