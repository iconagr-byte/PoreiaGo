import { Link } from 'react-router-dom';

const SECTIONS = [
  {
    title: 'Λογαριασμός',
    body: 'Όνομα, email, τηλέφωνο και τρόπος σύνδεσης (email ή Google) μένουν στον λογαριασμό σου για να μπαίνεις στο πορτοφόλι και να βλέπεις τις κρατήσεις του γραφείου σου.',
  },
  {
    title: 'Κρατήσεις',
    body: 'Η εφαρμογή δείχνει εισιτήρια λεωφορείου και ενοικιάσεις που ανήκουν στο γραφείο με το οποίο συνδέθηκε ο λογαριασμός. Δεν ανακατεύονται δεδομένα άλλου γραφείου.',
  },
  {
    title: 'Τοποθεσία οδηγού',
    body: 'Η τοποθεσία ζητείται μόνο όταν ο οδηγός πατάει «Έναρξη βάρδιας». Στέλνεται στο γραφείο για τον ζωντανό χάρτη όσο η βάρδια είναι ανοιχτή. Οι πελάτες δεν στέλνουν τοποθεσία.',
  },
  {
    title: 'Κάμερα',
    body: 'Η κάμερα ανοίγει μόνο αφού πατήσεις «Άνοιγμα κάμερας», για να διαβαστεί ένα QR εισιτηρίου. Δεν αποθηκεύεται βίντεο.',
  },
  {
    title: 'Ειδοποιήσεις',
    body: 'Αν τις επιτρέψεις, η εφαρμογή στέλνει ειδοποιήσεις για τη βάρδια, την κράτηση ή μήνυμα του γραφείου.',
  },
  {
    title: 'Αντίγραφο ασφαλείας συσκευής',
    body: 'Η εφαρμογή δεν επιτρέπει στο Android backup να πάρει τα στοιχεία σύνδεσης από τη συσκευή.',
  },
];

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f]">
      <div className="mx-auto max-w-2xl px-5 py-10">
        <p className="text-[13px] font-semibold text-[#0a7a6c]">PoreiaGo</p>
        <h1 className="mt-2 text-[32px] font-semibold tracking-tight">Πολιτική απορρήτου</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#6e6e73]">
          Η εφαρμογή κρατάει όσα χρειάζονται για την είσοδο, τις κρατήσεις και, για τον οδηγό, τη βάρδια.
          Τα δεδομένα μένουν στον server του γραφείου.
        </p>
        <div className="mt-8 space-y-3">
          {SECTIONS.map((section) => (
            <section key={section.title} className="rounded-[18px] border border-black/[0.06] bg-white p-4">
              <h2 className="text-[17px] font-semibold">{section.title}</h2>
              <p className="mt-1.5 text-[14px] leading-relaxed text-[#6e6e73]">{section.body}</p>
            </section>
          ))}
        </div>
        <p className="mt-8 text-[14px] leading-relaxed text-[#6e6e73]">
          Για διόρθωση ή διαγραφή στοιχείων, στείλε μήνυμα από τη{' '}
          <Link to="/contact" className="font-semibold text-[#0a7a6c]">
            φόρμα επικοινωνίας
          </Link>
          .
        </p>
        <p className="mt-6">
          <Link to="/" className="text-[14px] font-semibold text-[#1d1d1f]">
            Αρχική
          </Link>
        </p>
      </div>
    </main>
  );
}
