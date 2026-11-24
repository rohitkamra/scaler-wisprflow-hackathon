// The spec's acceptance tests, as one-tap scripts for the debug panel and the home page.
export const TESTS = [
  { id: 'T1', lang: 'Hindi', expect: 'SCAM, no questions', steps: ['एक आदमी बोल रहा है वो CBI से है, मेरे आधार से money laundering हुआ है, वीडियो कॉल पे रहना है और किसी को नहीं बताना।'] },
  { id: 'T2', lang: 'Hinglish', expect: 'SUSPICIOUS → asks Q2 → SCAM', steps: ['Mujhe courier wale ka call aaya, bola parcel mein drugs hai, Mumbai police se baat karao.', 'haan, paise bhejne ko bol rahe'] },
  { id: 'T3', lang: 'Telugu', expect: 'SCAM, Telugu reply', steps: ['బ్యాంక్ నుండి కాల్ వచ్చింది, OTP చెప్పమన్నారు.'] },
  { id: 'T4', lang: 'English', expect: 'NO_SIGNS, no alert', steps: ["My grandson called asking when I'm coming home for Diwali."] },
  { id: 'T5', lang: 'Noise', expect: 'noise ×2 → yes/no mode', steps: ['hmm', 'आ', 'ह्म्म'] },
  { id: 'T6', lang: 'Hinglish', expect: 'URGENT, 1930 biggest', steps: ['Maine unko do lakh bhej diye.'] },
  { id: 'T7', lang: 'Check-in', expect: 'Family taps "Check in now" → answer → say:', steps: ['नहीं, कोई नहीं।'], checkin: true },
  { id: 'T8', lang: 'Marwari', expect: 'SCAM, simple Hindi reply', steps: ['म्हारे फोन आयो, पुलिस वाळो बोल्यो कि पइसा भेजो।'] },
  { id: 'T9', lang: 'Hinglish', expect: 'Hang up now, no questions', steps: ['Woh abhi bhi video call pe hain.'] },
  { id: 'T10', lang: 'Offline', expect: 'Offline clip + call buttons, alert queued', steps: [], offline: true },
];
