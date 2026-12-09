import { useState } from 'react';
import './StudioPlaylist.css';

const playlistUrl = 'https://open.spotify.com/playlist/1yPKqH9fszS1eUoPiubrAI';
export function StudioPlaylistLink() {
  return <a className="studio-playlist-link" href={playlistUrl} target="_blank" rel="noopener noreferrer">
    Studio playlist on Spotify <span aria-hidden="true">↗</span>
  </a>;
}
export function StudioPlaylist() {
  const [open, setOpen] = useState(false);
  return <section className="studio-listening" aria-labelledby="studio-listening-title">
    <div className="studio-listening-copy"><h2 id="studio-listening-title">In the studio</h2><p>Forest &amp; Flowers, in music.</p></div>
    <div className="studio-listening-actions">
      <button type="button" aria-expanded={open} aria-controls="studio-playlist-player" onClick={() => setOpen(value => !value)}>{open ? 'Close player' : 'Listen to the playlist'}<span aria-hidden="true">{open ? '−' : '+'}</span></button>
      <a href={playlistUrl} target="_blank" rel="noopener noreferrer">Open in Spotify<span className="visually-hidden"> (opens in a new tab)</span></a>
    </div>
    <div id="studio-playlist-player" className="studio-listening-player" hidden={!open}>
      {open && <iframe title="Forest & Flowers — Vudi’s Spotify playlist" src="https://open.spotify.com/embed/playlist/1yPKqH9fszS1eUoPiubrAI?theme=0" width="100%" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowFullScreen loading="lazy"/>}
    </div>
  </section>;
}
