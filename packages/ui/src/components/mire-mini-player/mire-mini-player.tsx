import { Component, Element, Event, Host, Prop, State, Watch, h } from '@stencil/core';
import type { EventEmitter } from '@stencil/core';
import { readJson, readRecord } from '../../utils/elements.ts';
import { SEEK_STEPS, seekValue } from '../../utils/video.ts';
import { scrollBehavior } from '../../utils/shell.ts';
import { lyricsScroll } from '../../utils/music.ts';
import type { MiniPlayerIcons, MiniPlayerLabels, MiniPlayerLyrics } from '../../utils/music.ts';

type RangeEl = HTMLElement & { refresh?: () => Promise<void> };

/** Après un défilement à la main, la ligne en cours n'est plus suivie pendant ce temps (ms). */
const HAND_SCROLL_MS = 4000;

/**
 * Mini-lecteur de musique (P4-15), en bas de l'écran : le morceau en cours (pochette, titre, dossier et place dans la
 * file d'attente), les commandes, la position et le volume, partagé avec le lecteur vidéo. Hôte du contrôleur
 * `mire-mini-player` : ses boutons sont des `ds-trigger` vers ses actions (morceau précédent, lecture, morceau suivant,
 * arrêt).
 *
 * Il n'a ni état ni accès au processus principal : la page (`src/renderer/players/audio.ts`) tient la file et l'élément
 * audio, lui donne ce qu'il affiche, déjà rédigé, et reçoit les réglettes (`mireMusicSeek`, `mireMusicVolume`). Comme
 * dans l'interface historique, les réglettes se règlent à la souris : les flèches et la manette passent d'un bouton à
 * l'autre sans s'y arrêter.
 *
 * Paroles (P6-18a) : quand le morceau en a (`lyrics`), un bouton de plus ouvre une zone au-dessus de la bande. La ligne
 * en cours (`lyricsLine`) y est mise en avant et suivie ; la zone prend le focus et défile aux flèches, Échap la ferme.
 * Un lecteur d'écran lit le bouton (ouvert ou fermé), le nom de la zone et `aria-current` ; les lignes ne sont pas
 * annoncées une à une, elles couvriraient la musique.
 */
@Component({ tag: 'mire-mini-player', shadow: false })
export class MireMiniPlayer {
  @Element() host!: HTMLElement;

  /** Titre du morceau et sous-titre (dossier, place dans la file). */
  @Prop() heading = '';
  @Prop() subheading = '';

  /** Adresse de la pochette ; vide : pas de pochette. Une pochette illisible est cachée. */
  @Prop() cover = '';
  @State() coverFailed = false;

  /** Temps écoulé et durée, écrits (« 1:23 »), et proportion lue, de 0 à 1. */
  @Prop() current = '0:00';
  @Prop() duration = '0:00';
  @Prop() position = 0;

  /** Volume, de 0 à 1. */
  @Prop() volume = 1;

  /** Le morceau joue (le bouton montre « pause »). */
  @Prop() playing = false;

  /** Paroles du morceau, en JSON ou en objet ; vide : ni bouton ni zone. Ligne en cours (-1 : aucune), zone ouverte. */
  @Prop() lyrics: MiniPlayerLyrics | string = '';
  @Prop() lyricsLine = -1;
  @Prop() lyricsOpen = false;

  /** Textes (voir `MiniPlayerLabels`) et icônes, en JSON ou en objets. */
  @Prop() labels: MiniPlayerLabels | string = '';
  @Prop() icons: MiniPlayerIcons | string = '';

  /** La réglette de position bouge (`commit` faux) ou est lâchée (`commit` vrai) : proportion de 0 à 1. */
  @Event() mireMusicSeek!: EventEmitter<{ ratio: number; commit: boolean }>;
  /** La réglette du volume bouge ou est lâchée : volume de 0 à 1. */
  @Event() mireMusicVolume!: EventEmitter<{ value: number; commit: boolean }>;
  /** Échap (B à la manette) dans la zone des paroles : à fermer. */
  @Event() mireLyricsClose!: EventEmitter<void>;

  private seekInput?: HTMLInputElement;
  private volumeInput?: HTMLInputElement;
  private seeking = false;
  private lyricsBox?: HTMLElement;
  /** Suivi à faire au prochain rendu : revenir en haut (autre morceau), ou montrer la ligne en cours. */
  private follow: 'top' | 'line' | null = null;
  private handScrollAt = 0;

  connectedCallback() {
    this.host.dispatchEvent(new CustomEvent('mireConnect', { bubbles: true, detail: { tag: 'mire-mini-player' } }));
  }

  componentDidLoad() {
    this.syncSeek();
    this.syncVolume();
  }

  componentDidRender() {
    const box = this.lyricsBox;
    if (!this.follow || !box || box.hidden) return;
    if (this.follow === 'top') box.scrollTop = 0;
    const line = box.querySelector<HTMLElement>('[aria-current]');
    if (line) {
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const behavior = this.follow === 'top' ? 'auto' : scrollBehavior({ reducedMotion, sinceLast: Infinity });
      box.scrollTo({ top: line.offsetTop - (box.clientHeight - line.offsetHeight) / 2, behavior });
    }
    this.follow = null;
  }

  @Watch('lyrics')
  @Watch('lyricsOpen')
  resetLyrics() {
    this.follow = 'top';
    this.handScrollAt = 0;
  }

  @Watch('lyricsLine')
  followLine() {
    if (!this.follow && Date.now() - this.handScrollAt > HAND_SCROLL_MS) this.follow = 'line';
  }

  private onHandScroll = () => {
    this.handScrollAt = Date.now();
  };

  private onLyricsKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      e.preventDefault();
      this.mireLyricsClose.emit();
      return;
    }
    const box = e.currentTarget as HTMLElement;
    const by = lyricsScroll(e.key, box);
    if (!by) return;
    e.preventDefault();
    this.onHandScroll();
    box.scrollBy({ top: by });
  };

  @Watch('cover')
  resetCover() {
    this.coverFailed = false;
  }

  @Watch('position')
  syncSeek() {
    const input = this.seekInput;
    if (!input || this.seeking) return;
    input.value = String(seekValue(this.position));
    (input.parentElement as RangeEl).refresh?.();
  }

  @Watch('volume')
  syncVolume() {
    const input = this.volumeInput;
    if (!input) return;
    input.value = String(this.volume);
    (input.parentElement as RangeEl).refresh?.();
  }

  private onSeek = (commit: boolean) => (e: Event) => {
    this.seeking = !commit;
    this.mireMusicSeek.emit({ ratio: Number((e.target as HTMLInputElement).value) / SEEK_STEPS, commit });
  };

  private onVolume = (commit: boolean) => (e: Event) => {
    this.mireMusicVolume.emit({ value: Number((e.target as HTMLInputElement).value), commit });
  };

  /** Bouton rond à icône, dans le `ds-trigger` d'une action du mini-lecteur. */
  private iconButton(icon: string | undefined, label: string, big = false) {
    return <button type="button" class={{ 'mire-mini-player__icon': true, 'mire-mini-player__icon--big': big }} aria-label={label} innerHTML={icon ?? ''} />;
  }

  /** Zone des paroles, au-dessus de la bande. Une ligne vide est une pause (♪) ou un saut entre deux couplets. */
  private lyricsPanel(lyrics: MiniPlayerLyrics, l: MiniPlayerLabels) {
    return (
      <section
        id="mire-lyrics"
        class={{ 'mire-mini-player__lyrics': true, 'mire-mini-player__lyrics--synced': lyrics.synced }}
        aria-label={l.lyrics}
        tabindex="0"
        hidden={!this.lyricsOpen}
        ref={(el) => (this.lyricsBox = el)}
        onKeyDown={this.onLyricsKey}
        onWheel={this.onHandScroll}
        onPointerDown={this.onHandScroll}
      >
        {!lyrics.synced && <p class="mire-mini-player__lyrics-note">{l.lyricsUnsynced}</p>}
        {lyrics.lines.map(({ text }, i) => {
          const current = lyrics.synced && i === this.lyricsLine;
          return (
            <p class={{ 'mire-mini-player__line': true, 'mire-mini-player__line--current': current }} aria-current={current ? 'true' : undefined}>
              {text || (lyrics.synced ? <span aria-hidden="true">♪</span> : '')}
            </p>
          );
        })}
      </section>
    );
  }

  render() {
    const l = readJson<MiniPlayerLabels>(this.labels) ?? ({} as MiniPlayerLabels);
    const lyrics = readJson<MiniPlayerLyrics>(this.lyrics);
    const hasLyrics = !!lyrics?.lines?.length;
    const icons = readRecord<string>(this.icons as Record<string, string> | string) as MiniPlayerIcons;
    return (
      <Host class="mire-mini-player">
        <div class="mire-mini-player__meta">
          <img
            class="mire-mini-player__cover"
            alt=""
            src={this.cover || undefined}
            hidden={!this.cover || this.coverFailed}
            onError={() => (this.coverFailed = true)}
          />
          <div class="mire-mini-player__text">
            <div class="mire-mini-player__title">{this.heading}</div>
            <div class="mire-mini-player__sub">{this.subheading}</div>
          </div>
        </div>
        <div class="mire-mini-player__controls">
          <ds-trigger class="mire-mini-player__trigger" target="mire-mini-player" action="previous">
            {this.iconButton(icons.prev, l.prev)}
          </ds-trigger>
          <ds-trigger class="mire-mini-player__trigger" target="mire-mini-player" action="togglePlay">
            {this.iconButton(this.playing ? icons.pause : icons.play, l.play, true)}
          </ds-trigger>
          <ds-trigger class="mire-mini-player__trigger" target="mire-mini-player" action="next">
            {this.iconButton(icons.next, l.next)}
          </ds-trigger>
        </div>
        <div class="mire-mini-player__seek">
          <span class="mire-mini-player__current">{this.current}</span>
          <ds-range class="mire-mini-player__range">
            <input
              type="range"
              min="0"
              max={String(SEEK_STEPS)}
              tabindex="-1"
              aria-label={l.seek}
              ref={(el) => (this.seekInput = el)}
              onInput={this.onSeek(false)}
              onChange={this.onSeek(true)}
            />
          </ds-range>
          <span class="mire-mini-player__duration">{this.duration}</span>
        </div>
        <div class="mire-mini-player__volume">
          <span class="mire-mini-player__volume-icon" aria-hidden="true" innerHTML={icons.volume ?? ''} />
          <ds-range class="mire-mini-player__range">
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              tabindex="-1"
              aria-label={l.volume}
              ref={(el) => (this.volumeInput = el)}
              onInput={this.onVolume(false)}
              onChange={this.onVolume(true)}
            />
          </ds-range>
        </div>
        <div class="mire-mini-player__actions">
          {hasLyrics && (
            <ds-trigger key="lyrics" class="mire-mini-player__trigger" target="mire-mini-player" action="toggleLyrics">
              <button
                type="button"
                class={{ 'mire-mini-player__icon': true, 'mire-mini-player__icon--on': this.lyricsOpen }}
                aria-label={l.lyrics}
                aria-expanded={String(this.lyricsOpen)}
                aria-controls="mire-lyrics"
                innerHTML={icons.lyrics ?? ''}
              />
            </ds-trigger>
          )}
          <ds-trigger key="stop" class="mire-mini-player__trigger" target="mire-mini-player" action="stop">
            {this.iconButton(icons.close, l.stop)}
          </ds-trigger>
        </div>
        {hasLyrics && this.lyricsPanel(lyrics, l)}
      </Host>
    );
  }
}
