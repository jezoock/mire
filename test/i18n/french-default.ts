// Importé en premier par les tests dont les attentes sont en français : sans service de langue, le processus principal
// parle anglais depuis P5-08c ; ce module fixe le français (chaque fichier de test tourne dans son propre processus).
import { useLanguage } from '../../src/main/i18n/index.ts';
import { frenchTranslator } from './catalogs-fr.ts';

useLanguage(frenchTranslator());
