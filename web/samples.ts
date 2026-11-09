/** Ready-made datasets that show off a different corner of the parser each. */
export interface Sample {
  id: string
  label: string
  description: string
  /** Suggested parse options for this sample, applied when it is loaded. */
  delimiter: string
  comment: string
  firstRowIsHeader: boolean
  text: string
}

export const SAMPLES: readonly Sample[] = [
  {
    id: 'basic',
    label: 'Simple CSV',
    description: 'A plain comma-separated table with a header row.',
    delimiter: ',',
    comment: '',
    firstRowIsHeader: true,
    text: `id,name,role,joined,active
1,Alice Khan,Engineer,2021-03-14,true
2,Bob Rivera,Designer,2022-07-01,true
3,Carla Mosi,Manager,2020-11-23,false
4,Deepak Rao,Engineer,2023-01-09,true
5,Emma Lin,Analyst,2022-05-30,true`,
  },
  {
    id: 'quoted',
    label: 'Quoted fields',
    description: 'Fields containing commas, quotes and embedded newlines.',
    delimiter: ',',
    comment: '',
    firstRowIsHeader: true,
    text: `sku,product,price,notes
A-100,"Widget, deluxe",19.99,"Ships in 2 days
Backorder possible"
A-101,"Gadget ""Pro""",49.5,"Includes cable, adapter"
A-102,"Bracket, L-shaped",4.25,"Sold in packs of 10, 20 or 50"
A-103,Plain bolt,0.15,No special handling`,
  },
  {
    id: 'tsv',
    label: 'Tab-separated',
    description: 'A TSV export — switch the delimiter to tab (or auto-detect).',
    delimiter: '\t',
    comment: '',
    firstRowIsHeader: true,
    text: `country\tcapital\tpopulation\tgdp
Pakistan\tIslamabad\t241500000\t374.7
Japan\tTokyo\t124500000\t4231.1
Kenya\tNairobi\t54000000\t113.4
Norway\tOslo\t5500000\t482.2`,
  },
  {
    id: 'messy',
    label: 'Comments & ragged rows',
    description: 'A comment line, blank lines and rows with the wrong field count.',
    delimiter: ',',
    comment: '#',
    firstRowIsHeader: true,
    text: `# exported 2026-11-20, encoding utf-8
date,temperature,humidity,note
2026-11-18,12.4,60,clear
2026-11-19,9.8,72
2026-11-20,11.1,65,fog,extra-column-oops

2026-11-21,,80,sensor offline`,
  },
]
