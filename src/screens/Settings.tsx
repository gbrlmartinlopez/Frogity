import { setOfflineNews, useOfflineNews } from '../lib/offlineNews';
import { tr } from '../lib/i18n';
import { StorageTools } from './StorageTools';
import { useEffect, useRef, useState } from 'react';
import { updateSettings, useStore } from '../lib/store';
import { docsWord, say } from '../lib/cheer';
import { Icon } from '../ui/Icon';
import { Ruler, Segmented, Sheet, Toggle, toast } from '../ui/kit';
import { isNative } from '../lib/native';
import { notifyPermission, refreshReminder } from '../lib/reminders';
import { getFolders, linkFolder, rescanAll, unlinkFolder, type LinkedFolder } from '../lib/linked';
import { formatSize } from '../lib/library';
import { FontsSheet } from '../reader/sheets';
import { About } from './About';
import { loc, useLang } from '../lib/i18n';
import { APP_VERSION, PLAY_URL } from '../lib/config';
import { openExternal } from '../lib/native';
import { PrivacySheet } from '../ui/PrivacySheet';
import { FroggyKey } from './FroggyKey';
import { fontById } from '../lib/fonts';
import { detectLang } from '../lib/voices';
import { PLAN_LANGS, readLangs, runPlan } from '../lib/downloads';
import { LangChips } from '../ui/LangChips';
import { askWorkFree, workFree } from '../lib/workNotice';
import { DictsSheet } from './Dicts';
import { VoicePrefSheet } from '../reader/VoicePrefSheet';
import { NEURAL_PREFIX, NEURAL_VOICES, VOICE_LANGS } from '../lib/neural';
import { WhatsNew } from './WhatsNew';

export function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore((x) => x.settings);
  const [, langPref, setLang] = useLang();
  const docs = useStore((x) => x.docs);
  const [usage, setUsage] = useState<string>('');
  const [name, setName] = useState(s.name);
  const voiceT = useRef(0);
  const [fonts, setFonts] = useState(false);
  const [dicts, setDicts] = useState(false);
  const [voices, setVoices] = useState(false);
  const [about, setAbout] = useState(false);
  const [priv, setPriv] = useState(false);
  const [news, setNews] = useState(false);
  const [adv, setAdv] = useState(false);
  const [folders, setFolders] = useState<LinkedFolder[]>([]);
  const [scanning, setScanning] = useState(false);
  const [free, setFree] = useState(true);
  useEffect(() => {
    if (!isNative) return;
    const look = () => void workFree().then(setFree);
    look();
    // coming back from the phone's own dialog: show what was chosen
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  useEffect(() => {
    if (!open) return;
    setName(s.name);
    if (isNative) getFolders().then(setFolders);
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ? formatSize(e.usage) : ''));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet open={open} onClose={onClose} title={tr("App Settings")} className="settings">
      <div className="sheet-body">
        <Segmented
          light
          value={s.appTheme}
          onChange={(v) => updateSettings({ appTheme: v })}
          options={[
            { value: 'light', label: <Icon name="sun" size={18} />, aria: 'Light' },
            { value: 'system', label: <><HalfCircle />{tr(" System")}</>, aria: 'System' },
            { value: 'dark', label: <Icon name="moon" size={18} />, aria: 'Dark' },
          ]}
          className="w100 big-seg"
        />
        <hr className="hairline" style={{ margin: '22px 0 4px' }} />

        <div className="section-label">{tr("you")}</div>
        <div className="row">
          <span className="row-label" style={{ flex: 'none' }}>{tr("Name")}</span>
          <input
            value={name}
            onChange={(e) => {
              const v = e.target.value.replace(/^@+/, '').slice(0, 16);
              setName(v);
              updateSettings({ name: v.trim() || 'reader' });
            }}
            placeholder={tr("your name")}
            maxLength={16}
            style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: 16, fontWeight: 600, height: 44 }}
            aria-label={tr("Your name")}
          />
        </div>

        <div className="section-label">{tr("reading")}</div>
        <div className="lang-row">
          <div className="row-top">
            <Icon name="ear" />
            <div className="grow">
              <div className="row-label">{tr("Reading language")}</div>
              <div className="row-sub">{tr("Decides your natural reading voice")}</div>
            </div>
          </div>
          <LangChips
            value={s.lang || detectLang()}
            onChange={(v) => {
              updateSettings({ lang: v });
              // the voice follows once the choice has settled, not for every language tapped on the way
              clearTimeout(voiceT.current);
              // it joins the languages kept on the phone: its dictionary and natural voice download in the background
              voiceT.current = window.setTimeout(() => {
                if (PLAN_LANGS.includes(v)) void updateSettings({ readLangs: [...new Set([...readLangs(), v])] }).then(() => runPlan());
              }, 900);
            }}
          />
        </div>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setVoices(true)}>
          <Icon name="voice" />
          <div className="grow">
            <div className="row-label">{tr("Voice for each language")}</div>
            <div className="row-sub">
              {VOICE_LANGS.filter((l) => s.voiceByLang?.[l.code])
                .map((l) => {
                  const v = s.voiceByLang![l.code];
                  return `${l.label} · ${NEURAL_VOICES.find((x) => NEURAL_PREFIX + x.id === v)?.label ?? tr('phone')}`;
                })
                .join(', ') || tr('Asked the first time you listen to a book in a language')}
            </div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <div className="row">
          <Icon name="bookmark" />
          <div className="grow">
            <div className="row-label">{tr("One bookmark per book")}</div>
            <div className="row-sub">{s.oneBookmark ? tr("A new bookmark moves the old one here") : tr("New bookmarks are added to the old ones")}</div>
          </div>
          <Toggle on={!!s.oneBookmark} onChange={(v) => updateSettings({ oneBookmark: v })} label="One bookmark per book" />
        </div>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setFonts(true)}>
          <Icon name="text" />
          <div className="grow">
            <div className="row-label">{tr("Reading fonts")}</div>
            <div className="row-sub">
              {s.fontFaves.map((f) => fontById(f).name).join(' · ')}
            </div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => window.dispatchEvent(new Event('frogity:show-saves'))}>
          <Icon name="bookmark" />
          <div className="grow">
            <div className="row-label">{tr("Saved")}</div>
            <div className="row-sub">{tr("Your highlights from every book")}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setDicts(true)}>
          <Icon name="book" />
          <div className="grow">
            <div className="row-label">{tr("Dictionaries")}</div>
            <div className="row-sub">{tr("Look words up offline, in your language too")}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <NewsRow />
        <div className="row" style={{ marginTop: 8, flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div className="row-label">{tr("Language")}</div>
          <Segmented
            light
            value={langPref}
            onChange={(v) => setLang(v)}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'en', label: 'English' },
              { value: 'es', label: 'Español' },
              { value: 'fr', label: 'Français' },
            ]}
          />
        </div>
        <div className="row">
          <div className="grow">
            <div className="row-label">{tr("Open PDFs and Word files in")}</div>
          </div>
          <Segmented
            light
            value={s.defaultPdfMode}
            onChange={(v) => updateSettings({ defaultPdfMode: v })}
            options={[
              { value: 'page', label: 'Pages' },
              { value: 'liquid', label: 'Liquid' },
            ]}
          />
        </div>
        <div className="row">
          <Icon name="ear" />
          <div className="grow">
            <div className="row-label">{tr("Focus while listening")}</div>
            <div className="row-sub">{tr("Dim everything except the sentence being read")}</div>
          </div>
          <Toggle on={s.focusListen} onChange={(v) => updateSettings({ focusListen: v })} label="Focus while listening" />
        </div>
        <div className="row">
          <Icon name="vibrate" />
          <div className="grow">
            <div className="row-label">{tr("Haptic Feedback")}</div>
          </div>
          <Toggle on={s.haptics} onChange={(v) => updateSettings({ haptics: v })} label="Haptic feedback" />
        </div>

        <div className="section-label">{tr("reminders")}</div>
        <div className="row">
          <Icon name="timer" />
          <div className="grow">
            <div className="row-label">{tr("Evening reminder")}</div>
            <div className="row-sub">{isNative ? 'A quiet nudge to keep your streak. Skipped on days you’ve already reached your goal.' : 'Available in the Android app.'}</div>
          </div>
          <Toggle
            on={s.reminders}
            onChange={async (v) => {
              if (v && !(await notifyPermission(true))) return toast('Allow notifications for Frogity in Android settings to get reminders');
              updateSettings({ reminders: v });
              setTimeout(refreshReminder, 450);
            }}
            label="Evening reminder"
          />
        </div>
        {s.reminders && (
          <div className="row">
            <div className="grow">
              <div className="row-label">{tr("Remind me at")}</div>
            </div>
            <input
              type="time"
              className="time-field"
              value={s.reminderTime}
              onChange={(e) => {
                updateSettings({ reminderTime: e.target.value || '20:30' });
                setTimeout(refreshReminder, 450);
              }}
              aria-label={tr("Reminder time")}
            />
          </div>
        )}

        <div className="section-label">{tr("froggy")}</div>
        <FroggyKey />

        <div className="section-label">{tr("files")}</div>
        {isNative && (
          <>
            {folders.map((f) => (
              <div className="row" key={f.uri}>
                <Icon name="book" />
                <div className="grow">
                  <div className="row-label" style={{ fontSize: 15 }}>
                    {f.name}
                  </div>
                  <div className="row-sub">{tr("linked · ")}{docsWord(docs.filter((d) => d.folder === f.uri).length)}</div>
                </div>
                <button
                  className="pill sm ghost"
                  onClick={async () => {
                    await unlinkFolder(f.uri);
                    setFolders(await getFolders());
                    toast('Folder unlinked (your files are untouched)');
                  }}
                >{tr("Unlink")}</button>
              </div>
            ))}
            <div className="row">
              <Icon name="plus" />
              <div className="grow">
                <div className="row-label">{tr("Link a folder")}</div>
                <div className="row-sub">{tr("Documents inside appear in your library without being copied. Android won’t allow linking the Downloads folder itself: use Add → Files for those.")}</div>
              </div>
              <button
                className="pill sm"
                onClick={async () => {
                  const r = await linkFolder();
                  setFolders(await getFolders());
                  if (r.folder) toast(say(r.added === 1 ? '{n} document added' : '{n} documents added', { n: r.added }));
                }}
              >{tr("Choose")}</button>
            </div>
            {folders.length > 0 && (
              <div className="row">
                <Icon name="convert" />
                <div className="grow">
                  <div className="row-label">{tr("Rescan folders")}</div>
                </div>
                <button
                  className="pill sm ghost"
                  disabled={scanning}
                  onClick={async () => {
                    setScanning(true);
                    const n = await rescanAll();
                    setScanning(false);
                    toast(n ? `${n} new documents` : 'Up to date');
                  }}
                >
                  {scanning ? 'Scanning…' : 'Scan now'}
                </button>
              </div>
            )}
          </>
        )}
        <div className="row">
          <Icon name="book" />
          <div className="grow">
            <div className="row-label">{tr("Make Frogity your default reader")}</div>
            <div className="row-sub">
              {isNative
                ? 'Open any PDF/EPUB/DOCX in your file manager → “Open with” → Frogity → “Always”. Frogity also appears in the Share menu.'
                : 'Install the Android app to open files straight from your file manager.'}
            </div>
          </div>
        </div>
        {isNative && (
          <div className="row">
            <Icon name="clock" />
            <div className="grow">
              <div className="row-label">{tr("Keep reading in the background")}</div>
              <div className="row-sub">
                {free
                  ? 'On: scans and Liquid views carry on with the app closed or the screen off, and stop by themselves when done.'
                  : 'Off: your phone pauses Frogity to save battery, so long scans only move on while the app is open.'}
              </div>
            </div>
            {!free && (
              <button className="pill sm" onClick={() => askWorkFree()}>{tr("Allow")}</button>
            )}
          </div>
        )}
        <div className="row">
          <Icon name="grid" />
          <div className="grow">
            <div className="row-label">{tr("Storage")}</div>
            <div className="row-sub">
              {docsWord(docs.length)}{usage ? ` · ${usage} used` : ''}{tr(" · all on this device")}</div>
          </div>
        </div>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => { onClose(); updateSettings({ onboarded: false }); }}>
          <Icon name="ask" />
          <div className="grow">
            <div className="row-label">{tr("Replay the introduction")}</div>
            <div className="row-sub">{tr("The short tour of everything Frogity does")}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <div className="section-label">{tr("advanced")}</div>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setAdv((v) => !v)} aria-expanded={adv}>
          <Icon name="gear" />
          <div className="grow">
            <div className="row-label">{tr("Daily goal")}</div>
            <div className="row-sub">{s.dailyGoal}{tr(" min a day · changing it re-scales every streak mark")}</div>
          </div>
          <Icon name={adv ? 'up' : 'right'} size={18} />
        </button>
        {adv && (
          <>
            <p className="muted" style={{ margin: '4px 4px 6px', fontSize: 13 }}>{tr("A day counts toward your streak after one minute of reading. The goal fills the ring and decides what each mark in the calendar means.")}</p>
            <Ruler value={s.dailyGoal} min={5} max={120} step={5} onChange={(v) => updateSettings({ dailyGoal: v })} format={(v) => `${v}m`} label="Daily goal" />
          </>
        )}
        <button className="row ver-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setNews(true)}>
          <Icon name="info" />
          <div className="grow">
            <div className="row-label">{tr("Version")}</div>
            <div className="row-sub">{tr("What's new, and what came before")}</div>
          </div>
          <span className="ver mono">{APP_VERSION}</span>
          <Icon name="right" size={18} />
        </button>
        <div className="row">
          <Icon name="back" />
          <div className="grow">
            <div className="row-label">{tr('Ask before leaving')}</div>
            <div className="row-sub">{tr('When you press Back on the main screen')}</div>
          </div>
          <Toggle on={s.askExit !== false} onChange={(v) => updateSettings({ askExit: v })} label="Ask before leaving" />
        </div>
        <div className="section-label">{tr('help Frogity')}</div>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => void openExternal(PLAY_URL)}>
          <Icon name="star" />
          <div className="grow">
            <div className="row-label">{tr('Rate this app')}</div>
            <div className="row-sub">{tr('On Google Play. An honest line helps other readers find it')}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => window.dispatchEvent(new Event('frogity:feedback'))}>
          <Icon name="pen" />
          <div className="grow">
            <div className="row-label">{tr('Send feedback or report a problem')}</div>
            <div className="row-sub">{tr('By email. We read every message')}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setPriv(true)}>
          <Icon name="info" />
          <div className="grow">
            <div className="row-label">{tr('Privacy policy')}</div>
            <div className="row-sub">{tr('Opens here, also offline')}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setAbout(true)}>
          <Icon name="info" />
          <div className="grow">
            <div className="row-label">{tr("About, privacy & licences")}</div>
            <div className="row-sub">{tr("What leaves the phone, sources and open-source credits")}</div>
          </div>
          <Icon name="right" size={18} />
        </button>
        <div className="section-label">{tr("data")}</div>
        <StorageTools />
        <div className="settings-actions">
          <button className="pill ghost" onClick={() => void import("../lib/samples").then(m => m.addSamples(Date.now())).then(() => toast("Sample books added"))}>{tr("Add optional sample books")}</button>
        </div>
        <div style={{ textAlign: 'center', padding: '26px 0 10px' }} className="mono muted">
          <div style={{ fontSize: 11 }}>{tr("frogity ")}{APP_VERSION}{tr(" · free · no ads · no accounts · no tracking")}</div>
          <div style={{ fontSize: 10.5, marginTop: 6, lineHeight: 1.5 }}>{tr("Your library stays on this phone.")}<br />{tr("Only word lookups, saved links and the news use the internet.")}</div>
        </div>
      </div>
      <FontsSheet open={fonts} onClose={() => setFonts(false)} />
      <DictsSheet open={dicts} onClose={() => setDicts(false)} />
      <VoicePrefSheet open={voices} onClose={() => setVoices(false)} lang={VOICE_LANGS.some((l) => l.code === s.lang) ? s.lang : 'en'} />
      <PrivacySheet open={priv} onClose={() => setPriv(false)} />
      <About open={about} onClose={() => setAbout(false)} />
      <WhatsNew open={news} version={APP_VERSION} onClose={() => setNews(false)} />
    </Sheet>
  );
}

/** the day's news and articles, saved for the hours without a connection */
function NewsRow() {
  const s = useStore((x) => x.settings);
  const st = useOfflineNews();
  const fail = (e: unknown) => toast(tr((e as Error).message));
  return (
    <>
      <div className="row">
        <Icon name="download" />
        <div className="grow">
          <div className="row-label">{tr('News to read offline')}</div>
          <div className="row-sub">
            {st.busy !== null
              ? `${tr('Saving today to read offline')} · ${Math.round(st.busy * 100)}%`
              : s.offlineNews && st.at
                ? `${st.articles} ${tr('articles')} · ${(st.bytes / 1e6).toFixed(1)} MB · ${new Date(st.at).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
                : tr('Saves the day’s stories and articles when there is a connection. A few MB, never more than 25: yesterday’s are deleted.')}
          </div>
        </div>
        <Toggle on={!!s.offlineNews} onChange={(v) => void setOfflineNews(v).catch(fail)} label="News to read offline" />
      </div>
      {s.offlineNews && (
        <div className="row">
          <div className="grow">
            <div className="row-label">{tr('Only on Wi-Fi')}</div>
          </div>
          <Toggle on={s.offlineNewsWifi !== false} onChange={(v) => updateSettings({ offlineNewsWifi: v })} label="Save news only on Wi-Fi" />
        </div>
      )}
    </>
  );
}

function HalfCircle() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
    </svg>
  );
}
