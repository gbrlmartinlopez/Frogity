// "Studio" voices: neural text-to-speech that runs on the phone itself (Piper voices through ONNX Runtime Web).
// A voice is downloaded once (about 60 MB, plus a one-time ~30 MB speech engine; free, no account) into the app's
// private storage and then works offline. Synthesis runs in a worker that keeps the voice loaded, and the audio is
// scheduled sentence by sentence on one timeline, so phrases follow each other without gaps.
//
// On Android the phone itself runs the voices (voiceNative.ts); the page only turns the text into sounds. Speech that has been made is
// kept (speechStore.ts), so the place you left starts at once.
import { filesOf, moveIn, nativeVoice, pcmOf, readNative, type VoicePlugin } from './voiceNative';
import { clearSpeech, getSpeech, putSpeech, type Speech } from './speechStore';

export type VoiceId = string;

export type Tier = 'light' | 'standard' | 'hd';
export interface NeuralVoice {
  id: VoiceId;
  label: string;
  note: string;
  lang: string; // BCP-47
  mb: number;
  /** light: smallest and fastest · standard: balanced (the default) · hd: richest, for recent phones */
  tier: Tier;
  /** the one offered first for its language (and for its kind of voice: one woman, one man) */
  rec?: boolean;
  /** a woman's or a man's voice (from the voice's own model card, or measured from its recording) */
  g: 'f' | 'm';
  /** the reader's number inside a voice that holds several ("…#name"), for its sample */
  sid?: number;
}

export const TIER_INFO: Record<Tier, { label: string; hint: string }> = {
  light: { label: 'Light', hint: 'small and very fast, any phone' },
  standard: { label: 'Standard', hint: 'natural and quick, most phones' },
  hd: { label: 'HD', hint: 'richest sound: needs a recent phone' },
};

/**
 * Languages the natural voices cover (the order they are listed in): the ones Frogity reads aloud in its own voices. Books in other
 * languages are read by the phone's own voice for them.
 */
export const VOICE_LANGS: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
];

/** Only voices of good quality (medium and high): the low ones sounded robotic next to the phone's own. */
export const NEURAL_VOICES: NeuralVoice[] = [
  // the recommended woman's and man's voice of each language come first; voices with '#' are readers inside one shared voice file
  { id: 'en_US-hfc_female-medium', label: 'Ava', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'f', rec: true },
  { id: 'en_US-ryan-medium', label: 'Ryan', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'm', rec: true },
  { id: 'en_US-amy-medium', label: 'Amy', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_US-kathleen-medium', label: 'Kathleen', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_US-kristin-medium', label: 'Kristin', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'f' },
  { id: 'en_US-lessac-medium', label: 'Lessac', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_US-ljspeech-medium', label: 'Linda', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'f' },
  { id: 'en_US-hifi_tts_92-medium', label: 'Hazel', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_US-hfc_male-medium', label: 'Hugo', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_US-joe-medium', label: 'Joe', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_US-john-medium', label: 'John', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'm' },
  { id: 'en_US-bryce-medium', label: 'Bryce', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'm' },
  { id: 'en_US-kusal-medium', label: 'Kusal', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_US-mike-medium', label: 'Mike', note: 'US', lang: 'en-US', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_US-norman-medium', label: 'Norman', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'm' },
  { id: 'en_US-reza_ibrahim-medium', label: 'Reza', note: 'US', lang: 'en-US', mb: 64, tier: 'standard', g: 'm' },
  { id: 'en_US-lessac-high', label: 'Lessac HD', note: 'US', lang: 'en-US', mb: 114, tier: 'hd', g: 'f' },
  { id: 'en_US-ljspeech-high', label: 'Linda HD', note: 'US', lang: 'en-US', mb: 114, tier: 'hd', g: 'f' },
  { id: 'en_US-ryan-high', label: 'Ryan HD', note: 'US', lang: 'en-US', mb: 121, tier: 'hd', g: 'm' },
  { id: 'en_GB-jenny_dioco-medium', label: 'Jenny', note: 'British', lang: 'en-GB', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_GB-cori-medium', label: 'Cori', note: 'British', lang: 'en-GB', mb: 63, tier: 'standard', g: 'f' },
  { id: 'en_GB-cori-high', label: 'Cori HD', note: 'British', lang: 'en-GB', mb: 114, tier: 'hd', g: 'f' },
  { id: 'en_GB-alan-medium', label: 'Alan', note: 'British', lang: 'en-GB', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_GB-northern_english_male-medium', label: 'Neil', note: 'Northern English', lang: 'en-GB', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_GB-alba-medium', label: 'Alba', note: 'Scottish', lang: 'en-GB', mb: 63, tier: 'standard', g: 'f' },
  { id: 'es_ES-davefx-medium', label: 'Dave', note: 'España', lang: 'es-ES', mb: 63, tier: 'standard', g: 'm', rec: true },
  { id: 'es_MX-ald-medium', label: 'Ald', note: 'México', lang: 'es-MX', mb: 63, tier: 'standard', g: 'm' },
  { id: 'es_MX-claude-high', label: 'Claude HD', note: 'México', lang: 'es-MX', mb: 63, tier: 'hd', g: 'f' },
  { id: 'es_AR-daniela-high', label: 'Daniela HD', note: 'Argentina', lang: 'es-AR', mb: 114, tier: 'hd', g: 'f' },
  { id: 'fr_FR-siwis-medium', label: 'Siwis', note: 'France', lang: 'fr-FR', mb: 63, tier: 'standard', g: 'f', rec: true },
  { id: 'fr_FR-tom-medium', label: 'Tom', note: 'France', lang: 'fr-FR', mb: 64, tier: 'standard', g: 'm', rec: true },
  { id: 'de_DE-kerstin-medium', label: 'Kerstin', note: 'Deutschland', lang: 'de-DE', mb: 63, tier: 'standard', g: 'f', rec: true },
  { id: 'de_DE-thorsten-medium', label: 'Thorsten', note: 'Deutschland', lang: 'de-DE', mb: 63, tier: 'standard', g: 'm', rec: true },
  { id: 'de_DE-thorsten-high', label: 'Thorsten HD', note: 'Deutschland', lang: 'de-DE', mb: 114, tier: 'hd', g: 'm' },
  { id: 'it_IT-paola-medium', label: 'Paola', note: 'Italia', lang: 'it-IT', mb: 63, tier: 'standard', g: 'f', rec: true },
  { id: 'it_IT-serena-medium', label: 'Serena', note: 'Italia', lang: 'it-IT', mb: 64, tier: 'standard', g: 'f' },
  { id: 'it_IT-serena-high', label: 'Serena HD', note: 'Italia', lang: 'it-IT', mb: 114, tier: 'hd', g: 'f' },
  { id: 'pt_BR-faber-medium', label: 'Faber', note: 'Brasil', lang: 'pt-BR', mb: 63, tier: 'standard', g: 'm', rec: true },
  { id: 'pt_BR-cadu-medium', label: 'Cadu', note: 'Brasil', lang: 'pt-BR', mb: 63, tier: 'standard', g: 'm' },
  { id: 'pt_BR-jeff-medium', label: 'Jeff', note: 'Brasil', lang: 'pt-BR', mb: 63, tier: 'standard', g: 'm' },
  { id: 'pt_PT-tugão-medium', label: 'Tugão', note: 'Portugal', lang: 'pt-PT', mb: 63, tier: 'standard', g: 'm' },
  { id: 'en_US-arctic-medium#axb', label: 'Abby', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 15 },
  { id: 'en_US-arctic-medium#ljm', label: 'Bea', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 11 },
  { id: 'en_US-arctic-medium#clb', label: 'Clara', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 4 },
  { id: 'en_US-arctic-medium#rms', label: 'Adam', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 1 },
  { id: 'en_US-arctic-medium#fem', label: 'Ben', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 10 },
  { id: 'en_US-arctic-medium#jmk', label: 'Cal', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 8 },
  { id: 'en_US-arctic-medium#aew', label: 'Dan', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 6 },
  { id: 'en_US-arctic-medium#bdl', label: 'Eli', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 7 },
  { id: 'en_US-arctic-medium#ksp', label: 'Finn', note: 'US', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 3 },
  { id: 'en_US-libritts_r-medium#16', label: 'Daisy', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 54 },
  { id: 'en_US-libritts_r-medium#100', label: 'Edie', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 60 },
  { id: 'en_US-libritts_r-medium#4899', label: 'Freya', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 29 },
  { id: 'en_US-libritts_r-medium#2592', label: 'Gemma', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 57 },
  { id: 'en_US-libritts_r-medium#93', label: 'Hannah', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 73 },
  { id: 'en_US-libritts_r-medium#6544', label: 'Iris', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 9 },
  { id: 'en_US-libritts_r-medium#4356', label: 'June', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 20 },
  { id: 'en_US-libritts_r-medium#6371', label: 'Kate', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'f', sid: 61 },
  { id: 'en_US-libritts_r-medium#7704', label: 'Gus', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 36 },
  { id: 'en_US-libritts_r-medium#7874', label: 'Hal', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 50 },
  { id: 'en_US-libritts_r-medium#8498', label: 'Ian', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 22 },
  { id: 'en_US-libritts_r-medium#7314', label: 'Jack', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 43 },
  { id: 'en_US-libritts_r-medium#922', label: 'Kit', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 5 },
  { id: 'en_US-libritts_r-medium#1638', label: 'Leo', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 7 },
  { id: 'en_US-libritts_r-medium#5935', label: 'Max', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 48 },
  { id: 'en_US-libritts_r-medium#2053', label: 'Ned', note: 'US', lang: 'en-US', mb: 79, tier: 'standard', g: 'm', sid: 52 },
  { id: 'en_GB-vctk-medium#p317', label: 'Lena', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 36 },
  { id: 'en_GB-vctk-medium#p307', label: 'Maya', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 49 },
  { id: 'en_GB-vctk-medium#p310', label: 'Nora', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 27 },
  { id: 'en_GB-vctk-medium#p248', label: 'Olive', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 87 },
  { id: 'en_GB-vctk-medium#p240', label: 'Pippa', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 86 },
  { id: 'en_GB-vctk-medium#p236', label: 'Quinn', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 1 },
  { id: 'en_GB-vctk-medium#p305', label: 'Rose', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 40 },
  { id: 'en_GB-vctk-medium#p351', label: 'Sadie', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 44 },
  { id: 'en_GB-vctk-medium#p254', label: 'Oscar', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 76 },
  { id: 'en_GB-vctk-medium#p237', label: 'Paul', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 102 },
  { id: 'en_GB-vctk-medium#p284', label: 'Rex', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 20 },
  { id: 'en_GB-vctk-medium#p256', label: 'Sam', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 104 },
  { id: 'en_GB-vctk-medium#p347', label: 'Theo', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 32 },
  { id: 'en_GB-vctk-medium#p281', label: 'Vic', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 13 },
  { id: 'en_GB-vctk-medium#p334', label: 'Will', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 29 },
  { id: 'en_GB-vctk-medium#p316', label: 'Alex', note: 'British & Irish', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 47 },
  { id: 'en_GB-aru-medium#04', label: 'Tess', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 11 },
  { id: 'en_GB-aru-medium#07', label: 'Una', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 10 },
  { id: 'en_GB-aru-medium#03', label: 'Vera', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 0 },
  { id: 'en_GB-aru-medium#08', label: 'Wren', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 5 },
  { id: 'en_GB-aru-medium#02', label: 'Bo', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 9 },
  { id: 'en_GB-aru-medium#01', label: 'Cole', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 3 },
  { id: 'en_GB-aru-medium#05', label: 'Drew', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 7 },
  { id: 'en_GB-aru-medium#12', label: 'Ed', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 8 },
  { id: 'en_GB-semaine-medium#poppy', label: 'Zoe', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 3 },
  { id: 'en_GB-semaine-medium#prudence', label: 'Ada', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'f', sid: 0 },
  { id: 'en_GB-semaine-medium#spike', label: 'Fred', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 1 },
  { id: 'en_GB-semaine-medium#obadiah', label: 'Gil', note: 'British', lang: 'en-GB', mb: 77, tier: 'standard', g: 'm', sid: 2 },
  { id: 'en_US-l2arctic-medium#HJK', label: 'Beth', note: 'Korean accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 11 },
  { id: 'en_US-l2arctic-medium#SVBI', label: 'Cleo', note: 'Hindi accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 2 },
  { id: 'en_US-l2arctic-medium#YDCK', label: 'Dora', note: 'Korean accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 15 },
  { id: 'en_US-l2arctic-medium#LXC', label: 'Ella', note: 'Mandarin accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 12 },
  { id: 'en_US-l2arctic-medium#ZHAA', label: 'Faye', note: 'Arabic accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 3 },
  { id: 'en_US-l2arctic-medium#SKA', label: 'Gwen', note: 'Arabic accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 23 },
  { id: 'en_US-l2arctic-medium#MBMPS', label: 'Holly', note: 'Spanish accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 7 },
  { id: 'en_US-l2arctic-medium#NJS', label: 'Ivy', note: 'Spanish accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 17 },
  { id: 'en_US-l2arctic-medium#TNI', label: 'Jade', note: 'Hindi accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 9 },
  { id: 'en_US-l2arctic-medium#NCC', label: 'Lily', note: 'Mandarin accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'f', sid: 13 },
  { id: 'en_US-l2arctic-medium#ERMS', label: 'Hank', note: 'Spanish accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 6 },
  { id: 'en_US-l2arctic-medium#HKK', label: 'Joel', note: 'Korean accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 16 },
  { id: 'en_US-l2arctic-medium#EBVS', label: 'Kurt', note: 'Spanish accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 22 },
  { id: 'en_US-l2arctic-medium#ABA', label: 'Lou', note: 'Arabic accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 21 },
  { id: 'en_US-l2arctic-medium#TXHC', label: 'Mark', note: 'Mandarin accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 0 },
  { id: 'en_US-l2arctic-medium#YKWK', label: 'Nate', note: 'Korean accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 14 },
  { id: 'en_US-l2arctic-medium#TLV', label: 'Otis', note: 'Vietnamese accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 5 },
  { id: 'en_US-l2arctic-medium#HQTV', label: 'Pete', note: 'Vietnamese accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 8 },
  { id: 'en_US-l2arctic-medium#ASI', label: 'Ray', note: 'Hindi accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 10 },
  { id: 'en_US-l2arctic-medium#RRBI', label: 'Seth', note: 'Hindi accent', lang: 'en-US', mb: 77, tier: 'standard', g: 'm', sid: 19 },
  { id: 'es_ES-sharvard-medium#F', label: 'Lucía', note: 'España', lang: 'es-ES', mb: 77, tier: 'standard', g: 'f', sid: 1, rec: true },
  { id: 'es_ES-sharvard-medium#M', label: 'Mario', note: 'España', lang: 'es-ES', mb: 77, tier: 'standard', g: 'm', sid: 0 },
  { id: 'fr_FR-upmc-medium#jessica', label: 'Jessica', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 0 },
  { id: 'fr_FR-upmc-medium#pierre', label: 'Pierre', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 1 },
  { id: 'fr_FR-mls-medium#6128', label: 'Amélie', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 14 },
  { id: 'fr_FR-mls-medium#1649', label: 'Brigitte', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 22 },
  { id: 'fr_FR-mls-medium#10620', label: 'Camille', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 34 },
  { id: 'fr_FR-mls-medium#1329', label: 'Chloé', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 43 },
  { id: 'fr_FR-mls-medium#14', label: 'Élise', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 48 },
  { id: 'fr_FR-mls-medium#103', label: 'Inès', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 47 },
  { id: 'fr_FR-mls-medium#9854', label: 'Léa', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 39 },
  { id: 'fr_FR-mls-medium#1474', label: 'Manon', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 3 },
  { id: 'fr_FR-mls-medium#10827', label: 'Margaux', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 29 },
  { id: 'fr_FR-mls-medium#13142', label: 'Noémie', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 31 },
  { id: 'fr_FR-mls-medium#12823', label: 'Pauline', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 18 },
  { id: 'fr_FR-mls-medium#12709', label: 'Sophie', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'f', sid: 4 },
  { id: 'fr_FR-mls-medium#7423', label: 'Antoine', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 5 },
  { id: 'fr_FR-mls-medium#6856', label: 'Bastien', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 45 },
  { id: 'fr_FR-mls-medium#1590', label: 'Clément', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 27 },
  { id: 'fr_FR-mls-medium#10058', label: 'Denis', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 46 },
  { id: 'fr_FR-mls-medium#9242', label: 'Émile', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 6 },
  { id: 'fr_FR-mls-medium#5764', label: 'Félix', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 16 },
  { id: 'fr_FR-mls-medium#8582', label: 'Gaspard', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 36 },
  { id: 'fr_FR-mls-medium#1840', label: 'Hugo', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 0 },
  { id: 'fr_FR-mls-medium#10065', label: 'Jules', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 13 },
  { id: 'fr_FR-mls-medium#8102', label: 'Louis', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 35 },
  { id: 'fr_FR-mls-medium#7377', label: 'Marius', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 40 },
  { id: 'fr_FR-mls-medium#13177', label: 'Noé', note: 'France', lang: 'fr-FR', mb: 77, tier: 'standard', g: 'm', sid: 33 },
  { id: 'de_DE-mls-medium#3885', label: 'Anna', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 15 },
  { id: 'de_DE-mls-medium#5424', label: 'Berta', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 12 },
  { id: 'de_DE-mls-medium#3990', label: 'Clara', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 10 },
  { id: 'de_DE-mls-medium#1649', label: 'Dora', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 26 },
  { id: 'de_DE-mls-medium#589', label: 'Elke', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 30 },
  { id: 'de_DE-mls-medium#9639', label: 'Frieda', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 19 },
  { id: 'de_DE-mls-medium#12899', label: 'Greta', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 40 },
  { id: 'de_DE-mls-medium#20', label: 'Hanna', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'f', sid: 38 },
  { id: 'de_DE-mls-medium#3503', label: 'Anton', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 7 },
  { id: 'de_DE-mls-medium#12415', label: 'Bernd', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 16 },
  { id: 'de_DE-mls-medium#253', label: 'Carl', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 39 },
  { id: 'de_DE-mls-medium#6880', label: 'Dieter', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 47 },
  { id: 'de_DE-mls-medium#5055', label: 'Emil', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 6 },
  { id: 'de_DE-mls-medium#9132', label: 'Fritz', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 9 },
  { id: 'de_DE-mls-medium#5753', label: 'Georg', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 11 },
  { id: 'de_DE-mls-medium#3494', label: 'Hans', note: 'Deutschland', lang: 'de-DE', mb: 77, tier: 'standard', g: 'm', sid: 20 },
];

/** the voice file a voice lives in: several readers can share one ("en_US-arctic-medium#slt" → "en_US-arctic-medium") */
export const modelOf = (id: VoiceId) => id.split('#')[0];

/** The voice offered first for a language (light on slow phones). */
export const recommendedFor = (lang: string, tier: Tier = 'standard') => NEURAL_VOICES.find((v) => v.lang.slice(0, 2) === lang && v.tier === tier && (v.rec || tier !== 'standard')) ?? NEURAL_VOICES.find((v) => v.lang.slice(0, 2) === lang && v.rec) ?? NEURAL_VOICES.find((v) => v.lang.slice(0, 2) === lang);
/** The lighter voice of the same language, if there is one. */
export const lighterThan = (v: NeuralVoice) => NEURAL_VOICES.find((x) => x.lang.slice(0, 2) === v.lang.slice(0, 2) && (v.tier === 'hd' ? x.tier === 'standard' && x.rec : v.tier === 'standard' ? x.tier === 'light' : false));

export const NEURAL_PREFIX = 'neural:';
export const isNeural = (voice?: string): voice is string => !!voice && voice.startsWith(NEURAL_PREFIX);
export const neuralId = (voice: string) => voice.slice(NEURAL_PREFIX.length) as VoiceId;

const HF = 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main';
// each file from more than one place: a host that is slow or blocked where the reader is must not leave them without the voice
const RUNTIME: { name: string; urls: string[] }[] = [
  { name: 'ort-wasm-simd.wasm', urls: ['https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/ort-wasm-simd.wasm', 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm', 'https://unpkg.com/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm'] },
  { name: 'piper_phonemize.wasm', urls: ['https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm', 'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm'] },
  { name: 'piper_phonemize.data', urls: ['https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data', 'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data'] },
];
const HF2 = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

/** A short recording of the voice (about 5 s), streamed when you tap ▶ — no download of the voice needed. */
export const sampleUrl = (id: VoiceId) =>
  `https://huggingface.co/rhasspy/piper-voices/resolve/main/${voicePath(modelOf(id)).split('/').slice(0, -1).join('/')}/samples/speaker_${NEURAL_VOICES.find((v) => v.id === id)?.sid ?? 0}.mp3`;

/** en_US-ryan-medium → en/en_US/ryan/medium/en_US-ryan-medium */
const voicePath = (id: string) => {
  const [loc, ...rest] = id.split('-');
  const quality = rest[rest.length - 1];
  const name = rest.slice(0, -1).join('-');
  return `${loc.split('_')[0]}/${loc}/${name}/${quality}/${id}`;
};

/** Needs WebAssembly, workers and the browser's private file store (all current Android WebViews have them). */
export const neuralSupported = () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined' && !!navigator.storage?.getDirectory;

const dir = async (name: string, create = false) => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create });
const has = async (d: FileSystemDirectoryHandle, name: string) => {
  try {
    await d.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
};

/** The size of a file, 0 when there is none. (One being downloaded, or whose download was cut off, exists but is empty.) */
const sizeOf = async (d: FileSystemDirectoryHandle, name: string) => {
  try {
    return (await (await d.getFileHandle(name)).getFile()).size;
  } catch {
    return 0;
  }
};

async function runtimeReady() {
  try {
    return await has(await dir('piper-rt'), 'rt.ok');
  } catch {
    return false;
  }
}

/** every reader of a voice file that is on the phone is ready too */
const withReaders = (models: string[]) => [...models, ...NEURAL_VOICES.filter((v) => v.id.includes('#') && models.includes(modelOf(v.id))).map((v) => v.id)];
const PH = ['piper_phonemize.wasm', 'piper_phonemize.data'];
/** voices an earlier version kept in the page's own store */
const pageVoices = async () => {
  const out: string[] = [];
  try {
    const d = await dir('piper');
    for await (const k of d.keys()) if (k.endsWith('.onnx') && (await sizeOf(d, k)) > 1_000_000 && (await sizeOf(d, `${k}.json`)) > 0) out.push(k.slice(0, -5));
  } catch {
    /* none */
  }
  return out;
};

/** Voices that are fully installed (voice files and the speech engine). */
export async function neuralStored(): Promise<string[]> {
  const nat = await nativeVoice();
  if (nat) {
    try {
      const f = await filesOf(nat);
      const old = await runtimeReady();
      if (!old && !PH.every((n) => f.get(n))) return [];
      const own = [...f].filter(([n, size]) => n.endsWith('.onnx') && size > 1_000_000 && f.get(`${n}.json`)).map(([n]) => n.slice(0, -5));
      return withReaders([...new Set([...own, ...(old ? await pageVoices() : [])])]);
    } catch {
      return [];
    }
  }
  try {
    if (!(await runtimeReady())) return [];
    return withReaders(await pageVoices());
  } catch {
    return [];
  }
}

async function save(d: FileSystemDirectoryHandle, name: string, from: string | string[], onBytes: (n: number) => void) {
  let r: Response | null = null;
  let why = '';
  for (const url of Array.isArray(from) ? from : [from]) {
    try {
      const x = await fetch(url);
      if (x.ok && x.body) {
        r = x;
        break;
      }
      why = String(x.status);
    } catch (e) {
      why = (e as Error).message;
    }
  }
  if (!r?.body) throw new Error(`download failed (${why})`);
  const w = await (await d.getFileHandle(name, { create: true })).createWritable();
  const reader = r.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await w.write(value);
      onBytes(value.length);
    }
    await w.close();
  } catch (e) {
    // cut off half way: nothing is left behind that could pass for the whole file
    await w.abort().catch(() => {});
    await d.removeEntry(name).catch(() => {});
    throw e;
  }
}

let rtLoad: Promise<void> | null = null;
/** the speech engine's files, fetched once even when two voices are asked for at the same time */
function ensureRuntime(bump: (n: number) => void) {
  rtLoad ??= (async () => {
    if (await runtimeReady()) return;
    const d = await dir('piper-rt', true);
    for (const f of RUNTIME) await save(d, f.name, f.urls, bump);
    await (await d.getFileHandle('rt.ok', { create: true })).createWritable().then((w) => w.close());
  })().finally(() => (rtLoad = null));
  return rtLoad;
}

const inflight = new Map<VoiceId, { p: Promise<void>; subs: Set<(f: number) => void> }>();
/** Downloads a voice (and the engine, the first time). Asked for again while it is downloading, the same download is shared. */
export function neuralDownload(voice: VoiceId, onProgress: (fraction: number) => void): Promise<void> {
  const id = modelOf(voice);
  let job = inflight.get(id);
  if (!job) {
    const subs = new Set<(f: number) => void>();
    const tell = (f: number) => subs.forEach((s) => s(f));
    const p = (async () => {
      const bases = [`${HF}/${voicePath(id)}.onnx`, `${HF2}/${voicePath(id)}.onnx`];
      const nat = await nativeVoice();
      if (nat) {
        // by the app itself: it goes on where it was cut off, also with Frogity in the background
        const have = await filesOf(nat);
        const files = [
          ...((await runtimeReady()) ? [] : RUNTIME.filter((f) => PH.includes(f.name))),
          { name: `${id}.onnx.json`, urls: bases.map((b) => `${b}.json`) },
          { name: `${id}.onnx`, urls: bases },
        ].filter((f) => !have.get(f.name));
        const total = (files.some((f) => PH.includes(f.name)) ? 18_700_000 : 0) + (NEURAL_VOICES.find((v) => modelOf(v.id) === id)?.mb ?? 63) * 1_000_000;
        const h = await nat.addListener('progress', (e) => e.key === id && tell(Math.min(0.99, e.got / total)));
        try {
          await nat.download({ key: id, files });
        } finally {
          void h.remove();
        }
        return tell(1);
      }
      const needRt = !(await runtimeReady());
      const total = (needRt ? 29_300_000 : 0) + (NEURAL_VOICES.find((v) => modelOf(v.id) === id)?.mb ?? 63) * 1_000_000;
      let got = 0;
      const bump = (n: number) => tell(Math.min(0.99, (got += n) / total));
      if (needRt) await ensureRuntime(bump);
      const d = await dir('piper', true);
      await save(d, `${id}.onnx.json`, bases.map((b) => `${b}.json`), bump);
      await save(d, `${id}.onnx`, bases, bump);
      tell(1);
    })().finally(() => inflight.delete(id));
    job = { p, subs };
    inflight.set(id, job);
  }
  const j = job;
  j.subs.add(onProgress);
  return j.p.finally(() => j.subs.delete(onProgress));
}
/** a voice that is downloading right now */
export const neuralDownloading = (id: VoiceId) => inflight.has(modelOf(id));

/** Removes a voice's file (and with it every reader that shares it). */
export async function neuralRemove(voice: VoiceId) {
  const id = modelOf(voice);
  void clearSpeech(); // what it had already read ahead goes with it
  const nat = await nativeVoice();
  if (nat) await nat.remove({ names: [`${id}.onnx`, `${id}.onnx.json`] }).catch(() => {});
  try {
    const d = await dir('piper');
    await d.removeEntry(`${id}.onnx`).catch(() => {});
    await d.removeEntry(`${id}.onnx.json`).catch(() => {});
  } catch {
    /* already gone */
  }
}

// ------------------------------------------------------------------ engine (worker)
export class NeuralEngine {
  private w: Worker | null = null;
  private seq = 0;
  private waits = new Map<number, { ok: (v: { samples: Float32Array; rate: number; ms?: number } | { rtf: number } | void) => void; fail: (e: Error) => void; say: boolean }>();
  private voice = '';
  /** how long this phone takes to make one second of speech with the loaded voice (measured when it loaded) */
  rtf = 0;
  private loading: { voice: string; p: Promise<void> } | null = null;

  private worker() {
    if (!this.w) {
      this.w = new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module' });
      this.w.onmessage = (e: MessageEvent) => {
        const m = e.data as { type: string; id: number; samples?: Float32Array; rate?: number; message?: string; rtf?: number; ms?: number };
        const t = this.waits.get(m.id);
        if (!t) return;
        this.waits.delete(m.id);
        if (m.type === 'error') t.fail(new Error(m.message));
        else if (m.type === 'ids') t.ok({ ids: (m as { ids?: number[] }).ids } as never);
        else if (m.type === 'ready') t.ok({ rtf: m.rtf ?? 0 });
        else t.ok(m.samples ? { samples: m.samples, rate: m.rate!, ms: m.ms } : undefined);
      };
      this.w.onerror = (e) => {
        const err = new Error(e.message || 'the voice engine stopped');
        this.waits.forEach((t) => t.fail(err));
        this.waits.clear();
      };
    }
    return this.w;
  }
  private call<T>(msg: Record<string, unknown>): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((ok, fail) => {
      this.waits.set(id, { ok: ok as never, fail, say: msg.type === 'say' });
      this.worker().postMessage({ ...msg, id });
    });
  }
  /** the phone's own engine, once it has the voice loaded */
  private nat: { p: VoicePlugin; name: string; sid: number; scales: [number, number, number]; rate: number } | null = null;
  private natGen = 0;
  private natLast: Promise<unknown> = Promise.resolve();
  private async initNative(p: VoicePlugin, voice: VoiceId): Promise<{ rtf: number }> {
    const [id, speaker] = voice.split('#');
    const name = `${id}.onnx`;
    // a voice an earlier version kept in the page's store moves to the app's (once), and leaves its room there free
    if (!(await filesOf(p)).get(name)) {
      const d = await dir('piper');
      for (const n of [`${name}.json`, name]) await moveIn(p, n, await (await d.getFileHandle(n)).getFile());
      for (const n of [`${name}.json`, name]) await d.removeEntry(n).catch(() => {});
    }
    const { config } = await p.load({ name }).catch(async (e: Error) => {
      // the file itself is damaged: let it go, so it is downloaded again
      if (/protobuf|parsing|INVALID_GRAPH|corrupt/i.test(e.message)) await neuralRemove(voice);
      throw e;
    });
    const cfg = JSON.parse(config) as { audio: { sample_rate: number }; espeak: { voice: string }; inference: { noise_scale: number; length_scale: number; noise_w: number }; speaker_id_map?: Record<string, number> };
    const have = await filesOf(p);
    const part = async (n: string) => (have.get(n) ? new Blob([await readNative(p, n)]) : await (await (await dir('piper-rt')).getFileHandle(n)).getFile());
    await this.call({ type: 'sounds', lang: cfg.espeak.voice, wasm: await part(PH[0]), data: await part(PH[1]) });
    this.nat = { p, name, sid: speaker ? cfg.speaker_id_map?.[speaker] ?? 0 : 0, scales: [cfg.inference.noise_scale, cfg.inference.length_scale, cfg.inference.noise_w], rate: cfg.audio.sample_rate };
    // the first piece of all is slower than the rest (memory); the second says how fast this phone is
    await this.natSay('Ready.', 1);
    // measured before with this voice: not again (what is read from now on keeps the figure right), so it speaks sooner
    const known = localStorage.getItem('voice:rtf-of') === voice ? Number(localStorage.getItem('voice:rtf')) : 0;
    if (known > 0) return { rtf: known };
    const r = await this.natSay('The quick brown fox jumps over the lazy dog, and then it sleeps.', 1);
    return { rtf: Math.max(0.02, (r.ms ?? 0) / 1000 / (r.samples.length / r.rate)) };
  }
  /** One piece at a time; pieces that were given up while they waited are not made. */
  private natSay(text: string, rate: number): Promise<Speech> {
    const n = this.nat!;
    const gen = this.natGen;
    const job = this.natLast.then(async () => {
      if (gen !== this.natGen) throw new Error('stopped');
      const t0 = performance.now();
      const { ids } = await this.call<{ ids: number[] }>({ type: 'phon', text });
      if (gen !== this.natGen) throw new Error('stopped');
      const r = await n.p.run({ name: n.name, ids, sid: n.sid, scales: [n.scales[0], n.scales[1] / rate, n.scales[2]] });
      const out = { samples: pcmOf(r.pcm), rate: n.rate, ms: performance.now() - t0 };
      const secs = out.samples.length / out.rate;
      if (this.voice && this.rtf && secs > 1.5) this.keepRtf(this.voice, this.rtf * 0.7 + (out.ms / 1000 / secs) * 0.3);
      return out;
    });
    this.natLast = job.catch(() => {});
    return job;
  }
  private keepRtf(voice: VoiceId, rtf: number) {
    this.rtf = rtf;
    try {
      localStorage.setItem('voice:rtf', rtf.toFixed(3));
      localStorage.setItem('voice:rtf-of', voice);
    } catch {
      /* private mode */
    }
  }
  isReady(voice: VoiceId) {
    return this.voice === voice;
  }
  async init(voice: VoiceId) {
    if (this.voice === voice) return;
    // asked again while it is loading: wait for the same load
    if (this.loading?.voice === voice) return this.loading.p;
    const p = (async () => {
      const nat = await nativeVoice();
      const r = nat ? await this.initNative(nat, voice) : await this.call<{ rtf: number }>({ type: 'init', voice });
      this.voice = voice;
      this.keepRtf(voice, r.rtf);
      console.debug(`[studio] ${voice} ready · ${nat ? 'phone' : 'page'} engine · rtf ${r.rtf.toFixed(2)}`);
    })();
    this.loading = { voice, p };
    try {
      await p;
    } finally {
      if (this.loading?.p === p) this.loading = null;
    }
  }
  /** speech made lately, ready to be used again: what was prepared before Listen was pressed, and what a skip back asks for */
  private made = new Map<string, Speech>();
  private making = new Map<string, Promise<Speech>>();
  /** Is this piece already made (so it can be heard before the voice is even loaded)? */
  async has(voice: VoiceId, text: string, rate: number): Promise<boolean> {
    const key = `${voice}|${rate}|${text}`;
    if (this.made.has(key)) return true;
    const kept = await getSpeech(key);
    if (kept) this.made.set(key, kept);
    return !!kept;
  }
  say(text: string, rate: number, voice: VoiceId = this.voice): Promise<Speech> {
    const key = `${voice}|${rate}|${text}`;
    const had = this.made.get(key);
    if (had) return Promise.resolve(had);
    const now = this.making.get(key);
    if (now) return now;
    const gen = this.natGen;
    const p = (async () => {
      const kept = await getSpeech(key);
      if (kept) return kept;
      if (this.voice !== voice) await this.init(voice);
      if (gen !== this.natGen) throw new Error('stopped');
      const r = await this.make(text, rate);
      void putSpeech(key, r);
      return r;
    })().then((r) => {
      this.made.set(key, r);
      // about three minutes of speech at most (some 15 MB), the oldest let go first
      let n = 0;
      for (const v of this.made.values()) n += v.samples.length;
      for (const [k, v] of this.made) {
        if (n <= 4_000_000) break;
        this.made.delete(k);
        n -= v.samples.length;
      }
      return r;
    });
    this.making.set(key, p);
    const done = () => void (this.making.get(key) === p && this.making.delete(key));
    p.then(done, done);
    return p;
  }
  private make(text: string, rate: number) {
    const job = this.nat ? this.natSay(text, rate) : this.call<Speech>({ type: 'say', text, rate });
    // a piece that takes this long means the engine is stuck (a phone short of memory, a worker that died quietly):
    // start the engine afresh and say so, instead of waiting for ever
    let timer = 0;
    const limit = new Promise<never>((_, no) => {
      timer = window.setTimeout(() => {
        this.dispose();
        no(new Error('the voice engine stopped answering'));
      }, Math.max(25_000, text.length * 400));
    });
    return Promise.race([job, limit]).finally(() => clearTimeout(timer));
  }
  /** Stops at once: sentences waiting are dropped (the one being made finishes, and its result is ignored). */
  cancel() {
    this.natGen++;
    if (!this.w) return;
    this.making.clear();
    this.w.postMessage({ type: 'cancel' });
    const err = new Error('stopped');
    for (const [id, t] of [...this.waits]) {
      if (!t.say) continue; // a voice that is loading carries on: it is wanted again soon
      this.waits.delete(id);
      t.fail(err);
    }
  }
  dispose() {
    this.w?.terminate();
    this.w = null;
    this.voice = '';
    this.natGen++;
    this.natLast = Promise.resolve();
    void this.nat?.p.unload().catch(() => {});
    this.nat = null;
    this.loading = null;
    this.making.clear();
    this.waits.forEach((t) => t.fail(new Error('stopped')));
    this.waits.clear();
  }
}

/** How long the pieces are after the first few: the same for the same phone, so pieces made earlier fit. */
export const pieceSize = () => (Number(localStorage.getItem('voice:rtf') ?? 0) > 0.6 ? 170 : 300);

/** One engine for the whole app: the voice stays loaded between books, so Listen starts at once. */
export const sharedEngine = new NeuralEngine();

// ------------------------------------------------------------------ gapless playback
interface Slot {
  i: number; // sentence index
  start: number; // seconds on the audio clock
  end: number;
}
/** One stretch of speech that covers several sentences; `w` is each sentence's share of the text, used to time the highlight. */
export interface Part {
  i: number;
  w: number;
}

/** Plays chunk after chunk on one audio clock: each starts the instant the last one ends. */
export class NeuralPlayer {
  private ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  private nextAt = 0;
  private slots: Slot[] = [];
  private srcs: AudioBufferSourceNode[] = [];
  private held: { parts: Part[]; buf: AudioBuffer; gap: number }[] = [];
  private heldSecs = 0;
  private released = false;
  private born = performance.now();
  private paused = false; // we stopped the clock on purpose (waiting for the next piece)
  private watch = 0;
  constructor(
    private tempo = 1,
    private prebuffer = 1.4, // seconds of speech to have in hand before starting, so the first words never run dry
  ) {
    this.ctx.resume().catch(() => {});
    // the phone may stop the audio clock by itself (an incoming call, another app, the screen going off): start it again
    const wake = () => {
      if (!this.paused && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
    };
    this.ctx.onstatechange = wake;
    this.watch = window.setInterval(wake, 800);
    document.addEventListener('visibilitychange', wake);
    this.dropWake = () => document.removeEventListener('visibilitychange', wake);
  }
  private dropWake = () => {};
  /** seconds of speech that are scheduled but not yet heard */
  ahead() {
    return Math.max(0, this.nextAt - this.ctx.currentTime);
  }
  /** seconds of speech in hand that have not been heard yet, counting what is held back before the start */
  buffered() {
    return this.released ? this.ahead() : this.heldSecs;
  }
  /** Quiet trimmed from both ends (just enough so chunks join without a click), then a short, natural pause. */
  enqueue(parts: Part[], samples: Float32Array, rate: number, gapAfter: number) {
    let a = 0;
    let b = samples.length;
    const quiet = 0.006;
    while (a < b - 1 && Math.abs(samples[a]) < quiet) a++;
    while (b > a + 1 && Math.abs(samples[b - 1]) < quiet) b--;
    a = Math.max(0, a - Math.round(rate * 0.02));
    b = Math.min(samples.length, b + Math.round(rate * 0.03));
    const buf = this.ctx.createBuffer(1, b - a, rate);
    const data = samples.slice(a, b);
    // a very short fade on both ends: no clicks where one chunk meets the next
    const f = Math.min(data.length >> 1, Math.round(rate * 0.012));
    for (let k = 0; k < f; k++) {
      data[k] *= k / f;
      data[data.length - 1 - k] *= k / f;
    }
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    if (!this.released) {
      this.held.push({ parts, buf, gap: gapAfter });
      this.heldSecs += buf.duration / this.tempo;
      if (this.heldSecs >= this.prebuffer) this.release();
      return;
    }
    this.place(parts, buf, gapAfter);
  }
  private place(parts: Part[], buf: AudioBuffer, gapAfter: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = this.tempo;
    src.connect(this.ctx.destination);
    const at = Math.max(this.nextAt, this.ctx.currentTime + 0.05);
    if (this.nextAt && at - this.nextAt > 0.02) console.debug(`[studio] gap ${(at - this.nextAt).toFixed(2)} s (the next piece was not ready in time)`);
    if (!this.nextAt) console.debug(`[studio] first sound at +${Math.round(performance.now() - this.born)} ms`);
    const dur = buf.duration / this.tempo;
    src.start(at);
    // the highlight moves through the chunk's sentences in proportion to how much text each holds
    const sum = parts.reduce((x, p) => x + p.w, 0) || 1;
    let acc = 0;
    for (const p of parts) {
      this.slots.push({ i: p.i, start: at + (dur * acc) / sum, end: at + (dur * (acc + p.w)) / sum });
      acc += p.w;
    }
    this.nextAt = at + dur + gapAfter;
    this.srcs.push(src);
    src.onended = () => {
      const k = this.srcs.indexOf(src);
      if (k >= 0) this.srcs.splice(k, 1);
    };
  }
  /** Start playing what has been gathered so far (called automatically, or when there is no more to wait for). */
  release() {
    if (this.released) return;
    this.released = true;
    for (const h of this.held) this.place(h.parts, h.buf, h.gap);
    this.held = [];
  }
  /** Wait: the clock stops (nothing is heard) until `unhold`; what is placed meanwhile plays right after. */
  hold() {
    this.paused = true;
    this.ctx.suspend().catch(() => {});
  }
  unhold() {
    this.paused = false;
    this.ctx.resume().catch(() => {});
  }
  /** nothing at all was voiced */
  empty() {
    return this.slots.length === 0 && this.held.length === 0;
  }
  /** The sentence being heard now (stays on the last one through the pause that follows it). */
  current(): number | null {
    const t = this.ctx.currentTime;
    // what was heard long ago is forgotten, so a long listen (hours) does not keep growing a list that is searched every frame
    while (this.slots.length > 12 && this.slots[1].end < t - 30) this.slots.shift();
    let cur: number | null = null;
    for (const s of this.slots) {
      if (s.start <= t + 0.01) cur = s.i;
      else break;
    }
    return cur;
  }
  /** everything scheduled has been heard */
  drained() {
    return this.slots.length > 0 && this.ctx.currentTime >= (this.slots[this.slots.length - 1].end ?? 0);
  }
  started() {
    return this.slots.length > 0 && this.ctx.currentTime >= this.slots[0].start;
  }
  stop() {
    this.srcs.forEach((s) => {
      try {
        s.onended = null;
        s.stop();
      } catch {
        /* already stopped */
      }
    });
    this.srcs = [];
    this.slots = [];
    clearInterval(this.watch);
    this.dropWake();
    this.ctx.onstatechange = null;
    this.ctx.close().catch(() => {});
  }
}
