// What the steps of the films rest on. Every step names its sources from this list.
import type { Source } from "./timeline";

const MSD = "https://www.msdmanuals.com/professional";

export const SOURCES = {
  msdIntubation: { title: "MSD Manual Professional. Tracheal Intubation", url: `${MSD}/critical-care-medicine/respiratory-arrest/tracheal-intubation` },
  msdVideo: { title: "MSD Manual Professional. How To Do Orotracheal Intubation Using Video Laryngoscopy", url: `${MSD}/critical-care-medicine/how-to-do-other-airway-procedures/how-to-do-orotracheal-intubation-using-video-laryngoscopy` },
  puma: { title: "Chrimes et al. 2022. Preventing unrecognised oesophageal intubation (PUMA). Anaesthesia", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9804892/" },
  sitzwohl: { title: "Sitzwohl et al. 2010. Endobronchial intubation: depth, auscultation or chest movement. BMJ 341:c5943", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2977961/" },
  das2015: { title: "Difficult Airway Society 2015 guidelines. Br J Anaesth", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4650961/" },
  das2025: { title: "Difficult Airway Society 2025 guidelines. Plan D chart", url: "https://das.uk.com/guidelines/das_intubation_guidelines" },
  msdCric: { title: "MSD Manual Professional. How To Do a Percutaneous Cricothyrotomy", url: `${MSD}/critical-care-medicine/how-to-do-other-airway-procedures/how-to-do-a-percutaneous-cricothyrotomy` },
  msdNg: { title: "MSD Manual Professional. How To Insert a Nasogastric Tube", url: `${MSD}/gastrointestinal-disorders/how-to-do-gastrointestinal-procedures/how-to-insert-a-nasogastric-tube` },
  npsa: { title: "NPSA/2011/PSA002. Reducing the harm caused by misplaced nasogastric feeding tubes", url: "https://rcr.ac.uk/media/2gzh5qgp/rcr-audits_reducing-the-harm-caused-by-misplaced-nasogastric-feeding-tubes-in-adults-children-and-infants_2011.pdf" },
  hssib: { title: "HSSIB. Placement of nasogastric tubes: investigation report", url: "https://www.hssib.org.uk/patient-safety-investigations/placement-of-nasogastric-tubes/investigation-report/" },
  msdJugular: { title: "MSD Manual Professional. How To Do Internal Jugular Vein Cannulation, Ultrasound-Guided", url: `${MSD}/critical-care-medicine/how-to-do-central-vascular-procedures/how-to-do-internal-jugular-vein-cannulation-ultrasound-guided` },
  asa: { title: "ASA 2020. Practice Guidelines for Central Venous Access. Anesthesiology 132:8–43", url: "https://doi.org/10.1097/ALN.0000000000002864" },
  asaDigest: { title: "Medical Dialogues. Digest of the ASA 2020 recommendations", url: "https://speciality.medicaldialogues.in/central-venous-access-asa-2020-guidelines" },
  msdLumbar: { title: "MSD Manual Professional. How To Do Lumbar Puncture", url: `${MSD}/neurologic-disorders/how-to-do-lumbar-puncture/how-to-do-lumbar-puncture` },
  broadbent: { title: "Broadbent et al. 2000. Ability of anaesthetists to identify a marked lumbar interspace. Anaesthesia 55:1122", url: "https://www.ndm.ox.ac.uk/publication/108431" },
  msdTension: { title: "MSD Manual Professional. Tension Pneumothorax", url: `${MSD}/injuries-poisoning/thoracic-trauma/tension-pneumothorax` },
  msdNeedle: { title: "MSD Manual Professional. How To Do Needle Thoracostomy", url: `${MSD}/pulmonary-disorders/how-to-do-pulmonary-procedures/how-to-do-needle-thoracostomy` },
  msdDrain: { title: "MSD Manual Professional. How To Do Tube and Catheter Thoracostomy", url: `${MSD}/pulmonary-disorders/how-to-do-pulmonary-procedures/how-to-do-tube-and-catheter-thoracostomy` },
  lungUs: { title: "Ultrasound diagnosis of traumatic pneumothorax. PMC2700565", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC2700565/" },
  statTension: { title: "Tension Pneumothorax. StatPearls, NCBI Bookshelf", url: "https://www.ncbi.nlm.nih.gov/books/NBK559090/" },
  msdMi: { title: "MSD Manual Professional. Acute Myocardial Infarction", url: `${MSD}/cardiovascular-disorders/coronary-artery-disease/acute-myocardial-infarction-mi` },
  statInferior: { title: "Inferior Myocardial Infarction. StatPearls, NCBI Bookshelf", url: "https://www.ncbi.nlm.nih.gov/books/NBK470572/" },
  acs2025: { title: "Rao et al. 2025. ACC/AHA/ACEP/NAEMSP/SCAI Guideline for Acute Coronary Syndromes", url: "https://doi.org/10.1161/CIR.0000000000001309" },
  nitrates: { title: "Wilkinson-Stokes et al. 2023. Nitrates in right ventricular infarction. Emerg Med J 40:108", url: "https://emj.bmj.com/content/40/2/108" },
} satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;
