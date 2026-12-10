import { useEffect, useState } from "react";
import { AudioPlayer } from "../engine/audioPlayer";
import type { PlaybackState } from "../types/voice";

/** One AudioPlayer for the component's lifetime, with its state mirrored into React. */
export function useAudioPlayer() {
  // useState's initializer runs once: the player object is stable across renders.
  const [player] = useState(() => new AudioPlayer());
  const [state, setState] = useState<PlaybackState>(player.state);

  useEffect(() => {
    const unsubscribe = player.subscribe(setState);
    return () => {
      unsubscribe();
      player.dispose(); // closes the AudioContext
    };
  }, [player]);

  return { player, state };
}
