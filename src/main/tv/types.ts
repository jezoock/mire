/** Types de la télévision : chaînes données à l'interface, réponses du service et ses dépendances. */
import type { Element, ElementSourceRef } from '@mire/shared';
import type { ConfigService } from '../config/service.ts';

/** Chaîne donnée à l'interface : tirée de l'élément que la source d'un plugin a mis au catalogue (P5-06). */
export interface Channel {
  number: number | null;
  name: string;
  logo: string;
  /** Clé d'élément (`tv:<service>|<numéro>`) : l'interface la donne à `watch` pour la regarder. */
  key: string;
}

/** Réponse de `tvChannels` : les chaînes d'une liste, le portail d'un service web, ou une erreur à afficher. */
export type ChannelsResult =
  { ok: true; channels: Channel[] } | { ok: true; web: { id: string; url: string; name: string | undefined } } | { ok: false; error: string };

/** Réponse de `watch` : l'adresse du flux choisi et le titre à donner au lecteur, ou une erreur à afficher. */
export type ChannelStream = { ok: true; url: string; title: string } | { ok: false; error: string };

/** Sources des plugins (pont `sources`) : qui lit l'emplacement du service, sa dernière analyse. */
export interface TvReaders {
  /** Fin des synchronisations en cours (plugins démarrés, emplacements attribués). */
  ready(): Promise<void>;
  /** Vrai si la source d'un plugin a pris cet emplacement. */
  claimed(key: string): boolean;
  /** Analyse de nouveau ces emplacements. */
  rescan(keys: readonly string[]): Promise<void>;
  /** Message de la dernière analyse en échec (vide s'il n'y en a pas), `null` si elle a réussi. */
  failure(key: string): string | null;
}

export interface TvDeps {
  config: Pick<ConfigService, 'get' | 'update'>;
  catalog: { sources(): ElementSourceRef[]; keysOf(source: ElementSourceRef): string[]; element(key: unknown): Element | null };
  readers: TvReaders;
}
