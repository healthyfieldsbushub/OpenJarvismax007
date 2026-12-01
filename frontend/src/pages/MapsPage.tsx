import { useState, useEffect, useCallback, useRef } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';
import { MapPin, Navigation, Search, Bookmark, Trash2, Loader2, Route as RouteIcon } from 'lucide-react';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { formatZar } from '../lib/currency';
import { getBase } from '../lib/api';
import { ownerFetch } from '../lib/ownerSession';

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface SelectedPlace {
  id: string;
  name: string;
  address: string;
  location: LatLngLiteral;
}

interface SavedPlaceRecord {
  id: string;
  uid: string;
  name: string;
  address: string;
  placeId: string;
  lat: number;
  lng: number;
  notes: string;
  createdAt: string;
}

interface SuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  prediction: google.maps.places.PlacePrediction;
}

const DEFAULT_SA_CENTER: LatLngLiteral = { lat: -26.2041, lng: 28.0473 }; // Johannesburg, South Africa
const FUEL_COST_PER_KM_ZAR = 3.2;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /quota|429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT/i.test(msg);
}

function dispatchQuotaEventIfNeeded(err: unknown) {
  if (isQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function MapsInteractiveContent({
  savedPlaces,
  onSavePlace,
  onDeletePlace,
  canSaveToCloud,
}: {
  savedPlaces: SavedPlaceRecord[];
  onSavePlace: (place: SelectedPlace) => Promise<void>;
  onDeletePlace: (docId: string) => Promise<void>;
  canSaveToCloud: boolean;
}) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');

  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<SelectedPlace | null>(null);
  const [activeInfoId, setActiveInfoId] = useState<string | null>(null);

  const [originPlace, setOriginPlace] = useState<SelectedPlace | null>({
    id: 'origin-jhb',
    name: 'Johannesburg CBD',
    address: 'Johannesburg, South Africa',
    location: DEFAULT_SA_CENTER,
  });
  const [routeSummary, setRouteSummary] = useState<{
    distanceKm: number;
    durationMin: number;
    estimatedFuelZar: number;
  } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [computingRoute, setComputingRoute] = useState(false);
  const [savingPlace, setSavingPlace] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (placesLib && !sessionTokenRef.current) {
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
    }
  }, [placesLib]);

  const clearRoutePolylines = useCallback(() => {
    for (const poly of polylinesRef.current) {
      poly.setMap(null);
    }
    polylinesRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearRoutePolylines();
  }, [clearRoutePolylines]);

  // Modern Places API (New): AutocompleteSuggestion.fetchAutocompleteSuggestions
  useEffect(() => {
    if (!placesLib || searchInput.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const request: google.maps.places.AutocompleteRequest = {
          input: searchInput.trim(),
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['za', 'na', 'mw'],
        };
        const { suggestions: raw } =
          await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        if (cancelled) return;
        const mapped: SuggestionItem[] = raw
          .filter((s) => Boolean(s.placePrediction))
          .map((s, idx) => {
            const pred = s.placePrediction!;
            return {
              id: pred.placeId || `sug-${idx}`,
              mainText: pred.mainText?.text || pred.text?.text || '',
              secondaryText: pred.secondaryText?.text || '',
              prediction: pred,
            };
          });
        setSuggestions(mapped);
      } catch (err) {
        dispatchQuotaEventIfNeeded(err);
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, searchInput]);

  const handleSelectSuggestion = async (item: SuggestionItem) => {
    setSuggestions([]);
    setSearchInput(item.mainText);
    try {
      const place = item.prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'id'],
      });
      if (placesLib) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      if (!place.location) return;
      const loc: LatLngLiteral = {
        lat: place.location.lat(),
        lng: place.location.lng(),
      };
      const resolved: SelectedPlace = {
        id: place.id || item.id,
        name: place.displayName || item.mainText,
        address: place.formattedAddress || item.secondaryText,
        location: loc,
      };
      setSelectedPlace(resolved);
      setActiveInfoId(resolved.id);
      map?.panTo(loc);
      map?.setZoom(14);
    } catch (err) {
      dispatchQuotaEventIfNeeded(err);
    }
  };

  // Modern Routes API: Route.computeRoutes() + createPolylines()
  const handleComputeRoute = async (destination: SelectedPlace) => {
    if (!routesLib || !map || !originPlace) return;
    setComputingRoute(true);
    setRouteError(null);
    clearRoutePolylines();

    try {
      const RoutesApi = (routesLib as unknown as {
        Route?: {
          computeRoutes: (req: Record<string, unknown>) => Promise<{
            routes?: Array<{
              distanceMeters?: number;
              durationMillis?: number;
              viewport?: google.maps.LatLngBounds;
              createPolylines: (opts?: Record<string, unknown>) => google.maps.Polyline[];
            }>;
          }>;
        };
      }).Route;

      if (!RoutesApi || typeof RoutesApi.computeRoutes !== 'function') {
        throw new Error('Routes API library is still loading. Please try again.');
      }

      const { routes } = await RoutesApi.computeRoutes({
        origin: originPlace.location,
        destination: destination.location,
        travelMode: 'DRIVE',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });

      const primaryRoute = routes?.[0];
      if (!primaryRoute) {
        setRouteError('No driving route found between these points.');
        setRouteSummary(null);
        return;
      }

      const drawn = primaryRoute.createPolylines({
        polylineOptions: {
          strokeColor: '#3b82f6',
          strokeOpacity: 0.9,
          strokeWeight: 5,
        },
      });
      for (const poly of drawn) {
        poly.setMap(map);
      }
      polylinesRef.current = drawn;

      if (primaryRoute.viewport) {
        map.fitBounds(primaryRoute.viewport, 64);
      }

      const distanceKm = Number(((primaryRoute.distanceMeters || 0) / 1000).toFixed(1));
      const durationMin = Math.max(1, Math.round((primaryRoute.durationMillis || 0) / 60000));
      setRouteSummary({
        distanceKm,
        durationMin,
        estimatedFuelZar: Number((distanceKm * FUEL_COST_PER_KM_ZAR).toFixed(2)),
      });
    } catch (err: unknown) {
      dispatchQuotaEventIfNeeded(err);
      setRouteError(err instanceof Error ? err.message : 'Unable to compute route.');
      setRouteSummary(null);
    } finally {
      setComputingRoute(false);
    }
  };

  const handleSaveSelected = async () => {
    if (!selectedPlace || !canSaveToCloud) return;
    setSavingPlace(true);
    try {
      await onSavePlace(selectedPlace);
    } finally {
      setSavingPlace(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1 min-h-0">
      {/* Left sidebar: search, route, saved places */}
      <div className="hud-panel p-4 flex flex-col gap-4 overflow-y-auto max-h-[640px]">
        <div>
          <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
            Search Places (South Africa, Namibia, Malawi)
          </label>
          <div className="relative">
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-lg"
              style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <Search size={14} style={{ color: 'var(--color-text-tertiary)' }} />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search farm, market, depot, or city…"
                className="flex-1 bg-transparent outline-none text-xs"
                style={{ color: 'var(--color-text)' }}
              />
              {searching && <Loader2 size={13} className="animate-spin" style={{ color: 'var(--color-accent)' }} />}
            </div>

            {suggestions.length > 0 && (
              <div
                className="absolute left-0 right-0 mt-1 rounded-lg overflow-hidden shadow-xl z-20"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                {suggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="w-full text-left px-3 py-2 text-xs transition-colors cursor-pointer block"
                    style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                  >
                    <div className="font-medium">{item.mainText}</div>
                    {item.secondaryText && (
                      <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                        {item.secondaryText}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {selectedPlace && (
          <div
            className="rounded-lg p-3"
            style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
          >
            <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
              {selectedPlace.name}
            </div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
              {selectedPlace.address || `${selectedPlace.location.lat.toFixed(4)}, ${selectedPlace.location.lng.toFixed(4)}`}
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                type="button"
                onClick={() => handleComputeRoute(selectedPlace)}
                disabled={computingRoute}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {computingRoute ? <Loader2 size={12} className="animate-spin" /> : <Navigation size={12} />}
                Route from {originPlace?.name.split(' ')[0] || 'Origin'}
              </button>
              <button
                type="button"
                onClick={() => setOriginPlace(selectedPlace)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs cursor-pointer"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
              >
                Set as Origin
              </button>
              {canSaveToCloud && (
                <button
                  type="button"
                  onClick={handleSaveSelected}
                  disabled={savingPlace}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs cursor-pointer"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  <Bookmark size={12} />
                  {savingPlace ? 'Saving…' : 'Save'}
                </button>
              )}
            </div>
          </div>
        )}

        {routeSummary && (
          <div
            className="rounded-lg p-3"
            style={{ background: 'var(--color-accent-subtle)', border: '1px solid var(--color-accent)' }}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold mb-1.5" style={{ color: 'var(--color-text)' }}>
              <RouteIcon size={13} style={{ color: 'var(--color-accent)' }} />
              Route Summary
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Distance</div>
                <div className="font-semibold">{routeSummary.distanceKm} km</div>
              </div>
              <div>
                <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Drive Time</div>
                <div className="font-semibold">{routeSummary.durationMin} min</div>
              </div>
              <div>
                <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Est. Fuel</div>
                <div className="font-semibold" style={{ color: 'var(--color-success)' }}>
                  {formatZar(routeSummary.estimatedFuelZar)}
                </div>
              </div>
            </div>
          </div>
        )}

        {routeError && (
          <div className="text-xs px-3 py-2 rounded-lg" style={{ color: 'var(--color-error)', background: 'rgba(239,68,68,0.1)' }}>
            {routeError}
          </div>
        )}

        {/* Saved Places from Firestore */}
        <div className="pt-2" style={{ borderTop: '1px solid var(--color-border)' }}>
          <div className="text-xs font-semibold mb-2 flex items-center justify-between" style={{ color: 'var(--color-text-secondary)' }}>
            <span>Saved Locations ({savedPlaces.length})</span>
            {!canSaveToCloud && (
              <span className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Sign in on Workspace to sync
              </span>
            )}
          </div>
          {savedPlaces.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Search any place above and save depots, farms, or customer locations here.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {savedPlaces.map((sp) => (
                <div
                  key={sp.id}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg"
                  style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const target: SelectedPlace = {
                        id: sp.placeId || sp.id,
                        name: sp.name,
                        address: sp.address,
                        location: { lat: sp.lat, lng: sp.lng },
                      };
                      setSelectedPlace(target);
                      setActiveInfoId(target.id);
                      map?.panTo(target.location);
                      map?.setZoom(14);
                    }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="text-xs font-medium truncate" style={{ color: 'var(--color-text)' }}>
                      {sp.name}
                    </div>
                    <div className="text-[10px] truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                      {sp.address || `${sp.lat.toFixed(3)}, ${sp.lng.toFixed(3)}`}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlace(sp.id)}
                    className="p-1 rounded cursor-pointer"
                    style={{ color: 'var(--color-text-tertiary)' }}
                    title="Delete saved place"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right panel: Google Map with explicit height container */}
      <div className="lg:col-span-2 hud-panel overflow-hidden relative" style={{ height: '640px', minHeight: '480px' }}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={DEFAULT_SA_CENTER}
          defaultZoom={11}
          gestureHandling="greedy"
          disableDefaultUI={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          {originPlace && (
            <AdvancedMarker
              position={originPlace.location}
              title={`Origin: ${originPlace.name}`}
              onClick={() => setActiveInfoId('origin')}
            >
              <Pin background="#2563eb" glyphColor="#ffffff" borderColor="#1d4ed8" />
            </AdvancedMarker>
          )}

          {selectedPlace && (
            <AdvancedMarker
              position={selectedPlace.location}
              title={selectedPlace.name}
              onClick={() => setActiveInfoId(selectedPlace.id)}
            >
              <Pin background="#16a34a" glyphColor="#ffffff" borderColor="#15803d" />
            </AdvancedMarker>
          )}

          {savedPlaces.map((sp) => (
            <AdvancedMarker
              key={sp.id}
              position={{ lat: sp.lat, lng: sp.lng }}
              title={sp.name}
              onClick={() => setActiveInfoId(`saved-${sp.id}`)}
            >
              <Pin background="#f59e0b" glyphColor="#ffffff" borderColor="#b45309" />
            </AdvancedMarker>
          ))}

          {activeInfoId === selectedPlace?.id && selectedPlace && (
            <InfoWindow position={selectedPlace.location} onCloseClick={() => setActiveInfoId(null)}>
              <div style={{ color: '#111827', maxWidth: 220 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{selectedPlace.name}</div>
                {selectedPlace.address && (
                  <div style={{ fontSize: 11, color: '#4b5563', marginTop: 2 }}>{selectedPlace.address}</div>
                )}
              </div>
            </InfoWindow>
          )}

          {activeInfoId === 'origin' && originPlace && (
            <InfoWindow position={originPlace.location} onCloseClick={() => setActiveInfoId(null)}>
              <div style={{ color: '#111827', maxWidth: 200 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Origin: {originPlace.name}</div>
                <div style={{ fontSize: 11, color: '#4b5563' }}>{originPlace.address}</div>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </div>
    </div>
  );
}

export function MapsPage() {
  const { user, authReady } = useAuth();
  const [apiKey, setApiKey] = useState<string>(
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '',
  );
  const [loadingConfig, setLoadingConfig] = useState(!apiKey);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceRecord[]>([]);

  useEffect(() => {
    if (apiKey) {
      setLoadingConfig(false);
      return;
    }
    ownerFetch(`${getBase()}/api/maps/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.apiKey) setApiKey(String(data.apiKey));
      })
      .catch(() => {})
      .finally(() => setLoadingConfig(false));
  }, [apiKey]);

  useEffect(() => {
    if (!authReady || !user) {
      setSavedPlaces([]);
      return;
    }
    const path = `users/${user.uid}/savedPlaces`;
    const q = query(collection(db, 'users', user.uid, 'savedPlaces'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: SavedPlaceRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SavedPlaceRecord, 'id'>),
        }));
        setSavedPlaces(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return () => unsub();
  }, [authReady, user]);

  const handleSavePlace = async (place: SelectedPlace) => {
    if (!user) return;
    const path = `users/${user.uid}/savedPlaces`;
    try {
      await addDoc(collection(db, 'users', user.uid, 'savedPlaces'), {
        uid: user.uid,
        name: place.name.slice(0, 200),
        address: (place.address || '').slice(0, 400),
        placeId: (place.id || '').slice(0, 200),
        lat: place.location.lat,
        lng: place.location.lng,
        notes: '',
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeletePlace = async (docId: string) => {
    if (!user) return;
    const path = `users/${user.uid}/savedPlaces/${docId}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'savedPlaces', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <header>
          <div className="flex items-center gap-2">
            <MapPin size={18} style={{ color: 'var(--color-accent)' }} />
            <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
              Google Maps &amp; Route Planner (ZAR)
            </h1>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
            Search places across Southern Africa, plan driving routes with estimated ZAR fuel costs, and bookmark depots or client sites.
          </p>
        </header>

        {loadingConfig ? (
          <div className="hud-panel p-10 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            <Loader2 size={16} className="animate-spin" />
            Loading Google Maps configuration…
          </div>
        ) : !apiKey ? (
          <div className="hud-panel p-6 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            Google Maps API key is not present in the runtime environment yet. Add{' '}
            <code className="px-1.5 py-0.5 rounded" style={{ background: 'var(--color-bg-secondary)' }}>
              VITE_GOOGLE_MAPS_API_KEY
            </code>{' '}
            in AI Studio Secrets or restart the preview after provisioning.
          </div>
        ) : (
          <APIProvider apiKey={apiKey} language="en" region="ZA">
            <MapsInteractiveContent
              savedPlaces={savedPlaces}
              onSavePlace={handleSavePlace}
              onDeletePlace={handleDeletePlace}
              canSaveToCloud={Boolean(user)}
            />
          </APIProvider>
        )}
      </div>
    </div>
  );
}
