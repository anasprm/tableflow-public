import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Video, Maximize2, X, Settings, Plus, Trash2, Calendar, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';

function LiveVideo({ camera, fullscreen = false }) {
  const videoRef = useRef(null);
  const [error, setError] = useState('');
  const liveUrl = camera.live_url || (camera.source_url
    ? `http://${window.location.hostname}:1984/api/stream.m3u8?src=${encodeURIComponent(camera.source_url)}`
    : '');
  useEffect(() => {
    setError('');
    const video = videoRef.current;
    if (!video || !liveUrl) return;
    let hls;
    if (liveUrl.includes('.m3u8') && Hls.isSupported()) {
      hls = new Hls({ lowLatencyMode: true });
      hls.loadSource(liveUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setError('Live stream unavailable. Check camera bridge and source URL.');
      });
    } else {
      video.src = liveUrl;
    }
    return () => hls?.destroy();
  }, [liveUrl]);
  if (!liveUrl) {
    return (
      <div className={`flex h-full min-h-48 items-center justify-center bg-[#111827] text-center text-xs text-zinc-400 ${fullscreen ? 'min-h-[70vh]' : ''}`}>
        <div><AlertTriangle className="mx-auto mb-2 h-5 w-5 text-amber-400" /><p>Live source not configured</p><p className="mt-1 text-zinc-500">Add an HLS URL or RTSP source in camera settings.</p></div>
      </div>
    );
  }
  return (
    <div className={`relative h-full min-h-48 bg-black ${fullscreen ? 'min-h-[70vh]' : ''}`}>
      <video ref={videoRef} autoPlay muted playsInline controls={fullscreen} onError={() => setError('Live stream could not be opened.')} className="h-full w-full object-contain" />
      {error && <div className="absolute inset-x-3 bottom-3 rounded-lg bg-black/80 px-3 py-2 text-xs text-amber-200">{error}</div>}
    </div>
  );
}

function playbackUrl(camera, start, end) {
  if (!camera.playback_url) return '';
  return camera.playback_url
    .replaceAll('{start}', encodeURIComponent(start))
    .replaceAll('{end}', encodeURIComponent(end))
    .replaceAll('{camera}', encodeURIComponent(camera.source_url || camera.name));
}

export default function CCTV() {
  const { user } = useAuth();
  const [cameras, setCameras] = useState([]);
  const [selected, setSelected] = useState(null);
  const [fullscreenCamera, setFullscreenCamera] = useState(null);
  const [mode, setMode] = useState('live');
  const [start, setStart] = useState(() => new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 16));
  const [end, setEnd] = useState(() => new Date().toISOString().slice(0, 16));
  const [configOpen, setConfigOpen] = useState(false);
  const [cameraDeleteConfirm, setCameraDeleteConfirm] = useState(null);
  const [form, setForm] = useState({ name: '', location: '', source_url: '', live_url: '', playback_url: '', active: true, sort_order: 0 });
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const data = await apiFetch('/api/admin/cctv/cameras');
      setCameras(data.cameras || []);
      setSelected((current) => current || data.cameras?.[0] || null);
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => { load(); }, []);

  const activeCameras = useMemo(() => cameras.filter((c) => c.active), [cameras]);
  const selectedPlayback = selected ? playbackUrl(selected, start, end) : '';

  const openConfig = (camera = null) => {
    setForm(camera ? { ...camera, active: !!camera.active } : { name: '', location: '', source_url: '', live_url: '', playback_url: '', active: true, sort_order: cameras.length });
    setConfigOpen(true);
  };
  const saveCamera = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (form.id) await apiFetch(`/api/admin/cctv/cameras/${form.id}`, { method: 'PATCH', body: form });
      else await apiFetch('/api/admin/cctv/cameras', { method: 'POST', body: form });
      setConfigOpen(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  };
  const removeCamera = async () => {
    if (!cameraDeleteConfirm) return;
    await apiFetch(`/api/admin/cctv/cameras/${cameraDeleteConfirm.id}`, { method: 'DELETE' });
    setCameraDeleteConfirm(null);
    setConfigOpen(false);
    setSelected(null);
    load();
  };
  const shiftTimeline = (hours) => {
    const s = new Date(start);
    const e = new Date(end);
    s.setHours(s.getHours() + hours);
    e.setHours(e.getHours() + hours);
    setStart(s.toISOString().slice(0, 16));
    setEnd(e.toISOString().slice(0, 16));
  };

  if (user?.role !== 'owner') {
    return <div className="mx-auto max-w-2xl p-6"><div className="tf-card border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">CCTV access is restricted to the Owner.</div></div>;
  }

  return (
    <div className="tf-page-shell mx-auto max-w-[1600px] space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Store security</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">CCTV Overview</h1>
          <p className="mt-1 text-sm text-[#667085]">Live store cameras, fullscreen inspection, and past timeline playback.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => openConfig()} className="tf-btn-primary px-3 py-2 text-xs"><Plus className="h-3.5 w-3.5" /> Add Camera</button>
          <button onClick={() => openConfig(cameras[0] || null)} className="tf-btn-secondary px-3 py-2 text-xs"><Settings className="h-3.5 w-3.5" /> Manage</button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}

      <div className="tf-card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="grid grid-cols-2 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-1">
          <button onClick={() => setMode('live')} className={`rounded-md px-4 py-2 text-xs font-semibold ${mode === 'live' ? 'bg-white text-violet-700 shadow-sm' : 'text-zinc-600'}`}>Live</button>
          <button onClick={() => setMode('timeline')} className={`rounded-md px-4 py-2 text-xs font-semibold ${mode === 'timeline' ? 'bg-white text-violet-700 shadow-sm' : 'text-zinc-600'}`}>Past Timeline</button>
        </div>
        {mode === 'timeline' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button onClick={() => shiftTimeline(-1)} className="tf-btn-secondary px-2 py-1.5"><ChevronLeft className="h-3.5 w-3.5" /> -1h</button>
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className="tf-input px-2 py-1.5" />
            <span className="text-zinc-400">to</span>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className="tf-input px-2 py-1.5" />
            <button onClick={() => shiftTimeline(1)} className="tf-btn-secondary px-2 py-1.5">+1h <ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>

      {activeCameras.length === 0 ? (
        <div className="tf-card p-10 text-center"><Video className="mx-auto h-8 w-8 text-violet-500" /><h2 className="mt-3 text-sm font-semibold text-zinc-900">No cameras configured</h2><p className="mt-1 text-xs text-zinc-500">Add each camera’s live HLS URL or RTSP source and optional NVR playback URL.</p><button onClick={() => openConfig()} className="tf-btn-primary mt-4 px-4 py-2 text-xs"><Plus className="h-3.5 w-3.5" /> Add first camera</button></div>
      ) : mode === 'live' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {activeCameras.map((camera) => (
            <div key={camera.id} className="tf-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2"><div><p className="text-xs font-semibold text-zinc-900">{camera.name}</p><p className="text-xs text-zinc-500">{camera.location || 'Store'}</p></div><button onClick={() => setFullscreenCamera(camera)} className="rounded-lg border border-zinc-200 p-2 text-violet-700 hover:bg-violet-50" title="Open fullscreen"><Maximize2 className="h-4 w-4" /></button></div>
              <div className="aspect-video"><LiveVideo camera={camera} /></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-3">
            {activeCameras.map((camera) => <button key={camera.id} onClick={() => setSelected(camera)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left ${selected?.id === camera.id ? 'border-violet-400 bg-violet-50' : 'border-zinc-200 bg-white'}`}><Video className="h-4 w-4 text-violet-600" /><div><p className="text-xs font-semibold text-zinc-900">{camera.name}</p><p className="text-xs text-zinc-500">{camera.location || 'Store'}</p></div></button>)}
          </div>
          <div className="tf-card overflow-hidden lg:col-span-9">
            {selected ? selectedPlayback ? <iframe title={`Past video ${selected.name}`} src={selectedPlayback} className="h-[65vh] w-full border-0" allowFullScreen /> : <div className="flex h-[65vh] items-center justify-center bg-[#111827] text-center text-xs text-zinc-400"><div><Calendar className="mx-auto mb-2 h-6 w-6 text-violet-400" /><p>Past playback URL not configured</p><p className="mt-1 text-zinc-500">Enter an NVR playback URL with {'{start}'} and {'{end}'} placeholders.</p></div></div> : <div className="flex h-[65vh] items-center justify-center text-xs text-zinc-500">Select a camera.</div>}
          </div>
        </div>
      )}

      {fullscreenCamera && mode === 'live' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2 sm:p-6">
          <div className="relative h-full w-full max-w-[1800px]">
            <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent p-4 text-white"><div><p className="text-sm font-semibold">{fullscreenCamera.name}</p><p className="text-xs text-zinc-300">{fullscreenCamera.location || 'Store'} · Live</p></div><button onClick={() => setFullscreenCamera(null)} className="rounded-lg bg-black/50 p-2 hover:bg-black/70"><X className="h-5 w-5" /></button></div>
            <LiveVideo camera={fullscreenCamera} fullscreen />
          </div>
        </div>
      )}

      {cameraDeleteConfirm && (
        <PremiumModal
          open
          onClose={() => setCameraDeleteConfirm(null)}
          title={`Delete ${cameraDeleteConfirm.name}?`}
          description="This removes the camera configuration and live/playback links."
          tone="danger"
          size="sm"
          footer={
            <div className="flex gap-2">
              <button type="button" onClick={() => setCameraDeleteConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="button" onClick={removeCamera} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white">Delete Camera</button>
            </div>
          }
        >
          <p className="text-xs leading-relaxed text-zinc-600">Existing timeline/NVR records outside TableFlow are not deleted.</p>
        </PremiumModal>
      )}

      {configOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={() => setConfigOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="safe-bottom max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-xl">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-zinc-950">{form.id ? 'Edit Camera' : 'Add Camera'}</h2><button onClick={() => setConfigOpen(false)}><X className="h-4 w-4 text-zinc-500" /></button></div>
            <form onSubmit={saveCamera} className="mt-4 space-y-3 text-xs">
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Camera name (e.g. Front Entrance)" className="tf-input px-3 py-2" />
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Location (e.g. Front Entrance)" className="tf-input px-3 py-2" />
              <input value={form.source_url} onChange={(e) => setForm({ ...form, source_url: e.target.value })} placeholder="RTSP source: rtsp://user:pass@192.168.1.10:554/stream" className="tf-input px-3 py-2 font-mono" />
              <input value={form.live_url} onChange={(e) => setForm({ ...form, live_url: e.target.value })} placeholder="Live HLS URL: http://localhost:1984/api/stream.m3u8?src=camera1" className="tf-input px-3 py-2 font-mono" />
              <input value={form.playback_url} onChange={(e) => setForm({ ...form, playback_url: e.target.value })} placeholder="NVR playback URL with {start}, {end}, {camera}" className="tf-input px-3 py-2 font-mono" />
              <p className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-violet-900"><strong>Unknown camera/NVR:</strong> use the camera brand app/web portal to obtain its RTSP/HLS and playback URL. RTSP sources require a local go2rtc/FFmpeg bridge to become browser HLS.</p>
              <div className="flex items-center justify-between"><label className="flex items-center gap-2"><input type="checkbox" checked={!!form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active camera</label><input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} className="tf-input w-20 px-2 py-1.5" /></div>
              <div className="flex gap-2">{form.id && <button type="button" onClick={() => setCameraDeleteConfirm(form)} className="tf-btn-secondary px-3 py-2 text-red-700"><Trash2 className="h-3.5 w-3.5" /> Delete</button>}<button type="submit" className="tf-btn-primary flex-1 py-2">Save Camera</button></div>
            </form>
            {form.id && <div className="mt-4 border-t pt-3"><p className="mb-2 text-xs font-semibold text-zinc-600">Configured cameras</p>{cameras.map((c) => <button key={c.id} onClick={() => setForm({ ...c, active: !!c.active })} className="mr-2 mb-2 rounded-lg border px-2 py-1 text-xs hover:bg-zinc-50">{c.name}</button>)}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
