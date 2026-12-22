/**
 * Moods, read from the names of editor-made playlists ("Best Of Romance - Hindi", "Intense
 * Workout"). Audio alone couldn't tell moods apart in testing; editors' lists can.
 * Patterns are Postgres regular expressions, matched case-insensitively.
 */
export interface Mood {
  key: string;
  title: string;
  pattern: string;
}

// Use whole words in both Postgres and the assistant's JS matcher. Singer credits and
// standalone names like Shiv are too ambiguous to classify a recording.
const devotionalTerms =
  'ramayan(am|a|i)?|ram katha|ramcharitmanas|sundar ?kand|रामायण|रामचरितमानस|सुंदरकांड|devotional|bhakti|bhajans?|chalisa|chalisha|aart[iy]|mantras?|stotram?|kirtan|sankirtan|amritwani|hanuman ashtak|bajrang baan|om namah shivaya?|भक्ति|भजन|चालीसा|आरती|मंत्र|स्तोत्र|कीर्तन';
const wholeTerm = (terms: string) =>
  `(^|[^a-zA-Z0-9\u0900-\u097F])(${terms})($|[^a-zA-Z0-9\u0900-\u097F])`;
export const regionalPrayerPattern = wholeTerm(
  '(sanwariya|sanvariya|sawariya) (ji |jee )?seth|khatu shyam|khatushyam|ramdev ji|ramdevji|baba ramdev|salasar balaji|shyam baba|radhe radhe|sita ram|jai shree ram|सांवरिया सेठ|खाटू श्याम|रामदेवजी|सालासर बालाजी|राधे राधे'
);
export const devotionalTitle = wholeTerm(devotionalTerms);
export const devotionalPlaylist = wholeTerm(
  devotionalTerms + '|devi geet|chhath|krishna|shiv|hanuman|ganesh|navratri'
);

export const editorialMatch = `EXISTS (
  SELECT 1 FROM editorial_playlist_songs ps
  JOIN editorial_playlists p ON p.id = ps."playlistId"
  WHERE ps."songId" = s."songId" AND NOT p."isSingleArtist" AND p.name ~* :pattern
)`;
export const devotionalMetadata = `(s.name ~* :devotionalTitle OR s."albumName" ~* :devotionalTitle)`;
export const devotionalMatch = `(${devotionalMetadata} OR ${editorialMatch})`;

export const MOODS: Mood[] = [
  { key: 'romantic', title: 'Romantic', pattern: '(love|romantic|romance|ishq|pyaar|valentine)' },
  { key: 'sad', title: 'Sad', pattern: '(sad|heartbreak|broken|breakup|dard|tears|bewafa)' },
  { key: 'party', title: 'Party', pattern: '(party|dance|club|bhangra|wedding|shaadi)' },
  {
    key: 'chill',
    title: 'Chill',
    pattern: '(lo-?fi|chill|unplugged|acoustic|calm|relax|soft|sleep|rain|monsoon)',
  },
  { key: 'workout', title: 'Workout', pattern: '(workout|gym|treadmill|running|cardio)' },
  { key: 'hiphop', title: 'Hip hop', pattern: '(hip ?hop|rap)' },
  {
    key: 'retro',
    title: 'Retro',
    pattern: '(retro|old is gold|golden|classic|evergreen|[0-9]0s|purane)',
  },
  {
    key: 'devotional',
    title: 'Bhakti',
    pattern: devotionalPlaylist,
  },
];

export const moodByKey = (key: string): Mood | undefined => MOODS.find((mood) => mood.key === key);
