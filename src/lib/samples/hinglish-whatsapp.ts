import type { SampleBrief } from '@/lib/contracts';

const RAW_TEXT =
  'Bhai ek mast sa site chahiye apni sneaker reselling shop ke liye 🔥\n' +
  'Customers shoes browse karein, WhatsApp pe message karein, aur Razorpay se payment ho jaye.\n' +
  'Mobile pe smooth chalna chahiye, zyada log phone se hi kholte hain.\n' +
  'Budget dekhte hain pehle design dikhao, deadline ka koi scene nahi abhi.\n' +
  'Contact: rohan.demo@example.com | +91 98765 43210 🙏';

export const hinglishWhatsappSample: SampleBrief = {
  id: 'hinglish-whatsapp',
  title: 'Hinglish WhatsApp',
  tag: 'Slang + PII Demo',
  description:
    'Casual sneaker-shop WhatsApp message with Hinglish slang, emoji, Razorpay checkout, and fictional email/phone for PII masking.',
  rawText: RAW_TEXT,
};
