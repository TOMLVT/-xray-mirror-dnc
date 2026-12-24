// What the order of the layers rests on. Every recipe names its sources from this list.

const OPENSTAX = "https://openstax.org/books/anatomy-and-physiology-2e/pages";
const ox = (section: string, page: string): { title: string; url: string } => ({
  title: `OpenStax, Anatomy & Physiology 2e, ${section}`,
  url: `${OPENSTAX}/${page}`,
});

export const SPLIT_SOURCES = {
  skin: ox("5.1 Layers of the Skin", "5-1-layers-of-the-skin"),
  muscle: ox("10.2 Skeletal Muscle", "10-2-skeletal-muscle"),
  skull: ox("7.2 The Skull", "7-2-the-skull"),
  spine: ox("7.3 The Vertebral Column", "7-3-the-vertebral-column"),
  brain: ox("13.2 The Central Nervous System", "13-2-the-central-nervous-system"),
  eye: ox("14.1 Sensory Perception", "14-1-sensory-perception"),
  heart: ox("19.1 Heart Anatomy", "19-1-heart-anatomy"),
  airway: ox("22.1 Organs of the Respiratory System", "22-1-organs-and-structures-of-the-respiratory-system"),
  lung: ox("22.2 The Lungs", "22-2-the-lungs"),
  gutWall: ox("23.1 Overview of the Digestive System", "23-1-overview-of-the-digestive-system"),
  stomach: ox("23.4 The Stomach", "23-4-the-stomach"),
  gut: ox("23.5 The Small and Large Intestines", "23-5-the-small-and-large-intestines"),
  liver: ox("23.6 The Liver, Pancreas and Gallbladder", "23-6-accessory-organs-in-digestion-the-liver-pancreas-and-gallbladder"),
  bladder: ox("25.2 Gross Anatomy of Urine Transport", "25-2-gross-anatomy-of-urine-transport"),
  kidney: ox("25.3 Gross Anatomy of the Kidney", "25-3-gross-anatomy-of-the-kidney"),
  female: ox("27.2 Ovarian Reproductive System", "27-2-anatomy-and-physiology-of-the-ovarian-reproductive-system"),
  lungSegment: { title: "Wikipedia, Bronchopulmonary segment", url: "https://en.wikipedia.org/wiki/Bronchopulmonary_segment" },
  liverSegment: { title: "Wikipedia, Liver segment (Couinaud)", url: "https://en.wikipedia.org/wiki/Liver_segment" },
} as const;

export type SplitSource = keyof typeof SPLIT_SOURCES;
