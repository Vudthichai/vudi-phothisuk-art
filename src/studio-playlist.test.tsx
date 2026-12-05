// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StudioPlaylist } from './components/StudioPlaylist';
afterEach(cleanup);
it('keeps Spotify unloaded until requested and removes the player when closed', () => {
 const { container } = render(<StudioPlaylist/>);
 const button=screen.getByRole('button',{name:'Listen to the playlist'});
 expect(button.getAttribute('aria-expanded')).toBe('false');expect(container.querySelector('iframe')).toBeNull();
 fireEvent.click(button);expect(button.getAttribute('aria-expanded')).toBe('true');
 const player=screen.getByTitle('Forest & Flowers — Vudi’s Spotify playlist');expect(player.getAttribute('src')).toBe('https://open.spotify.com/embed/playlist/1yPKqH9fszS1eUoPiubrAI?theme=0');expect(player.getAttribute('height')).toBe('152');expect(player.getAttribute('src')).not.toContain('autoplay');
 fireEvent.click(screen.getByRole('button',{name:'Close player'}));expect(container.querySelector('iframe')).toBeNull();expect(button.getAttribute('aria-expanded')).toBe('false');
});
it('always offers the authentic playlist link without a tracking query',()=>{
 render(<StudioPlaylist/>);const link=screen.getByRole('link',{name:/Open in Spotify/});expect(link.getAttribute('href')).toBe('https://open.spotify.com/playlist/1yPKqH9fszS1eUoPiubrAI');expect(link.getAttribute('rel')).toContain('noopener');expect(link.getAttribute('target')).toBe('_blank');
});
