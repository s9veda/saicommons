import { useEffect, useState } from 'react';
import { api, type Places } from './api';

/** The zone, country and region lists. `places` stays null until they load. */
export function usePlaces() {
  const [places, setPlaces] = useState<Places | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api.places().then(
      (result) => { if (active) setPlaces(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, []);
  return { places, failed };
}
