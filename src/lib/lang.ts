/** The languages the screens can show. The text itself is the key: English is what the code says, the other languages are looked up here. */
export const LANGS = [{ code: "en", name: "English" }, { code: "hi", name: "हिन्दी" }, { code: "gu", name: "ગુજરાતી" }] as const;
import { HI_MORE, GU_MORE } from "./lang-more";
import { HI_SCREENS, GU_SCREENS } from "./lang-screens";
import { HI_LISTS, GU_LISTS } from "./lang-lists";
import { HI_COLLECTIONS, GU_COLLECTIONS } from "./lang-collections";
import { HI_ERRORS, GU_ERRORS } from "./lang-errors";
import { HI_SERVER, GU_SERVER } from "./lang-server";
import { HI_FLATS, GU_FLATS } from "./lang-flats";
import { HI_REST, GU_REST } from "./lang-rest";
export type Lang = (typeof LANGS)[number]["code"];
export const LANG_COOKIE = "lang";
export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v);
export const LOCALE: Record<Lang, string> = { en: "en-IN", hi: "hi-IN", gu: "gu-IN" };

const HI: Record<string, string> = {
  "Home": "होम", "Menu": "मेनू", "Add money": "पैसे जमा करें", "Add expense": "खर्च जोड़ें", "Language": "भाषा",
  "Sign in": "साइन इन करें", "Login name": "लॉगिन नाम", "Password": "पासवर्ड",
  "Use the login name the society gave you.": "सोसाइटी द्वारा दिया गया लॉगिन नाम लिखें।",
  "Forgot your password? Ask the society administrator to reset it.": "पासवर्ड भूल गए? सोसाइटी के एडमिनिस्ट्रेटर से रीसेट करवाएँ।",
  "How to use": "कैसे उपयोग करें", "Messages for me": "मेरे संदेश", "My own flat": "मेरा अपना फ्लैट", "Names and mobile numbers": "नाम और मोबाइल नंबर",
  "All collections": "सभी संग्रह", "Also the finished ones": "पूरे हो चुके भी", "Builder, donations and deposits": "बिल्डर, दान और जमा",
  "Money that is not from a flat’s dues": "फ्लैट के बकाया से अलग आया पैसा", "Notices": "सूचनाएँ", "Vehicles": "वाहन", "Parking": "पार्किंग",
  "Questions from owners": "मालिकों के सवाल", "People and passwords": "लोग और पासवर्ड", "Give someone a login": "किसी को लॉगिन दें", "Backup": "बैकअप",
  "Keep a safe copy": "सुरक्षित कॉपी रखें", "Reports": "रिपोर्ट", "PDF and Excel": "PDF और Excel", "All payments": "सभी भुगतान", "All expenses": "सभी खर्च",
  "Monthly bills": "मासिक बिल", "Bank and cash book": "बैंक और नकद बही", "Match with the bank statement": "बैंक स्टेटमेंट से मिलाएँ", "All flats": "सभी फ्लैट",
  "Documents": "दस्तावेज़", "Change history": "बदलावों का इतिहास", "For the accountant": "हिसाब रखने वाले के लिए", "Society account": "सोसाइटी खाता",
  "Collections and events": "संग्रह और कार्यक्रम", "What came in and what was spent": "क्या आया और क्या खर्च हुआ", "My vehicles": "मेरे वाहन",
  "Change my password": "मेरा पासवर्ड बदलें", "Sign out": "साइन आउट करें", "Change flat": "फ्लैट बदलें", "Who gave it?": "किसने दिया?", "A flat": "एक फ्लैट",
  "Builder office": "बिल्डर कार्यालय", "Donation": "दान", "Deposit": "जमा (डिपॉज़िट)", "Something else": "कुछ और", "Which flat paid?": "किस फ्लैट ने भुगतान किया?",
  "or tap the flat": "या फ्लैट पर टैप करें", "What is it for?": "यह किसलिए है?", "Others": "अन्य", "What is the money for?": "यह पैसा किसलिए है?",
  "Amount received": "प्राप्त राशि", "How was it paid?": "भुगतान कैसे हुआ?", "Cash": "नकद", "Bank transfer": "बैंक ट्रांसफ़र", "Cheque": "चेक",
  "Everything pending": "सारा बकाया", "Date": "तारीख", "Save": "सेव करें", "How much?": "कितनी राशि?", "What was it for?": "यह किसलिए था?",
  "Details": "विवरण", "Not paid yet": "अभी तक भुगतान नहीं हुआ", "Photo of the bill": "बिल की फ़ोटो", "Choose File": "फ़ाइल चुनें",
  "Paid to": "किसे भुगतान", "Tap the flat": "फ्लैट पर टैप करें", "Tap a flat to open it": "फ्लैट खोलने के लिए टैप करें",
  "The society has": "सोसाइटी के पास है", "Who has not paid": "किसने भुगतान नहीं किया", "Monthly account": "मासिक हिसाब",
  "What came in and where it went": "क्या आया और कहाँ गया", "Latest entries": "ताज़ा प्रविष्टियाँ", "New collection": "नया संग्रह", "Collections": "संग्रह",
};
const GU: Record<string, string> = {
  "Home": "હોમ", "Menu": "મેનુ", "Add money": "પૈસા ઉમેરો", "Add expense": "ખર્ચ ઉમેરો", "Language": "ભાષા",
  "Sign in": "સાઇન ઇન કરો", "Login name": "લૉગિન નામ", "Password": "પાસવર્ડ",
  "Use the login name the society gave you.": "સોસાયટીએ આપેલું લૉગિન નામ લખો.",
  "Forgot your password? Ask the society administrator to reset it.": "પાસવર્ડ ભૂલી ગયા? સોસાયટીના એડમિનિસ્ટ્રેટરને રીસેટ કરવા કહો.",
  "How to use": "કેવી રીતે વાપરવું", "Messages for me": "મારા સંદેશા", "My own flat": "મારો પોતાનો ફ્લેટ", "Names and mobile numbers": "નામ અને મોબાઇલ નંબર",
  "All collections": "બધા ઉઘરાણાં", "Also the finished ones": "પૂરા થયેલા પણ", "Builder, donations and deposits": "બિલ્ડર, દાન અને ડિપોઝિટ",
  "Money that is not from a flat’s dues": "ફ્લેટના બાકીથી અલગ આવેલા પૈસા", "Notices": "સૂચનાઓ", "Vehicles": "વાહનો", "Parking": "પાર્કિંગ",
  "Questions from owners": "માલિકોના પ્રશ્નો", "People and passwords": "લોકો અને પાસવર્ડ", "Give someone a login": "કોઈને લૉગિન આપો", "Backup": "બેકઅપ",
  "Keep a safe copy": "સુરક્ષિત નકલ રાખો", "Reports": "રિપોર્ટ", "PDF and Excel": "PDF અને Excel", "All payments": "બધી ચુકવણીઓ", "All expenses": "બધા ખર્ચ",
  "Monthly bills": "માસિક બિલ", "Bank and cash book": "બેંક અને રોકડ ખાતાવહી", "Match with the bank statement": "બેંક સ્ટેટમેન્ટ સાથે મેળવો", "All flats": "બધા ફ્લેટ",
  "Documents": "દસ્તાવેજો", "Change history": "ફેરફારોનો ઇતિહાસ", "For the accountant": "હિસાબનીસ માટે", "Society account": "સોસાયટીનો હિસાબ",
  "Collections and events": "ઉઘરાણાં અને પ્રસંગો", "What came in and what was spent": "શું આવ્યું અને શું ખર્ચાયું", "My vehicles": "મારાં વાહનો",
  "Change my password": "મારો પાસવર્ડ બદલો", "Sign out": "સાઇન આઉટ કરો", "Change flat": "ફ્લેટ બદલો", "Who gave it?": "કોણે આપ્યું?", "A flat": "એક ફ્લેટ",
  "Builder office": "બિલ્ડર ઓફિસ", "Donation": "દાન", "Deposit": "ડિપોઝિટ", "Something else": "બીજું કંઈક", "Which flat paid?": "કયા ફ્લેટે ચુકવ્યું?",
  "or tap the flat": "અથવા ફ્લેટ પર ટૅપ કરો", "What is it for?": "આ શા માટે છે?", "Others": "અન્ય", "What is the money for?": "આ પૈસા શા માટે છે?",
  "Amount received": "મળેલી રકમ", "How was it paid?": "ચુકવણી કેવી રીતે થઈ?", "Cash": "રોકડ", "Bank transfer": "બેંક ટ્રાન્સફર", "Cheque": "ચેક",
  "Everything pending": "બધું બાકી", "Date": "તારીખ", "Save": "સાચવો", "How much?": "કેટલી રકમ?", "What was it for?": "આ શા માટે હતું?",
  "Details": "વિગત", "Not paid yet": "હજુ ચૂકવ્યું નથી", "Photo of the bill": "બિલનો ફોટો", "Choose File": "ફાઇલ પસંદ કરો",
  "Paid to": "કોને ચૂકવ્યું", "Tap the flat": "ફ્લેટ પર ટૅપ કરો", "Tap a flat to open it": "ફ્લેટ ખોલવા માટે ટૅપ કરો",
  "The society has": "સોસાયટી પાસે છે", "Who has not paid": "કોણે ચૂકવ્યું નથી", "Monthly account": "માસિક હિસાબ",
  "What came in and where it went": "શું આવ્યું અને ક્યાં ગયું", "Latest entries": "તાજેતરની નોંધો", "New collection": "નવું ઉઘરાણું", "Collections": "ઉઘરાણાં",
};
const DICT: Record<Lang, Record<string, string>> = { en: {}, hi: { ...HI, ...HI_MORE, ...HI_SCREENS, ...HI_LISTS, ...HI_COLLECTIONS, ...HI_ERRORS, ...HI_SERVER, ...HI_FLATS, ...HI_REST }, gu: { ...GU, ...GU_MORE, ...GU_SCREENS, ...GU_LISTS, ...GU_COLLECTIONS, ...GU_ERRORS, ...GU_SERVER, ...GU_FLATS, ...GU_REST } };
/** The screen text in the chosen language. Text without a translation stays in English. */
/** Fills {name} places in the text with the values given. Works for English too. */
export function t(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  const out = DICT[lang][text] ?? text;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out;
}
