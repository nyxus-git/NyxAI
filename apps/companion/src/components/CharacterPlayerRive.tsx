import React from 'react';
import { CharacterRendererProps } from '../types/events';

/**
 * V2 upgrade renderer slot (Rive state machine with `state` + `mouthOpen` 0..100).
 * Accepts identical CharacterRendererProps so CharacterStage can swap renderers
 * without changing state logic or parent components.
 */
export const CharacterPlayerRive: React.FC<CharacterRendererProps> = ({
  posterUrl,
  stateLabel,
  state,
  mouth,
}) => {
  return (
    <img
      src={posterUrl}
      alt={`Nyx Rive fallback (${stateLabel})`}
      data-rive-state={state}
      data-rive-mouth-open={Math.round(mouth * 100)}
      className="nyx-character-layer"
    />
  );
};

