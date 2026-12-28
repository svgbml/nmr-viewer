# NMR-viewer

Maakt van een ruwe NMR-meting een figuur voor je verslag: het spectrum met shifts, integralen en namen van de signalen, plus een onderschrift en een tekstregel zoals `¹H-NMR (400 MHz, CDCl₃) δ 7,86 (d, J = 8,7 Hz, 2H) …`. Eén bestand dat zonder installatie en zonder internet in je browser werkt. Je kunt ook een structuur tekenen en het spectrum laten voorspellen.

*English: turns raw 1D NMR data (Bruker, JEOL, Varian, JCAMP-DX) into a labelled figure, a caption and a line for your report. It also predicts ¹H and ¹³C spectra from a drawn structure. One offline file. The program is in Dutch and English.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het verzonnen voorbeeld: een ¹H-spectrum met shifts, integralen en de tekstregel voor een verslag" width="1200"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/structure-dark.png"><img src="docs/screenshots/structure.png" alt="Het tekenbord met benzocaïne, de voorspelde signalen en het voorspelde spectrum onder het verzonnen voorbeeld" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Nmr-Viewer.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep de map van je meting in het venster, of een zip of bestand. Op het startscherm staat een verzonnen voorbeeld (¹H en ¹³C).

## Wat het leest

| Bron | Wat je opent |
| --- | --- |
| Bruker TopSpin | de map met `fid` en `acqus`, of een zip daarvan |
| JEOL Delta | `.jdf` |
| Varian, Agilent | de map met `fid` en `procpar` |
| JCAMP-DX | `.jdx`, `.dx` (spectrum of ruw signaal) |
| Tabel | `.csv` of `.txt` met twee kolommen: ppm en hoogte |

Niet: 2D-metingen, Mnova (`.mnova`) en Magritek (`.1d`). Exporteer die als JCAMP-DX.

## Wat het kan

- Van ruw signaal naar spectrum: lijnverbreding, Fouriertransformatie, automatische of handmatige fase, basislijn. Zit er een spectrum van het instrument bij, dan kun je dat ook kiezen.
- De schaal op het oplosmiddel zetten; signalen van oplosmiddel en water tellen niet mee.
- Pieken, integralen en eenvoudige koppelingspatronen (s, d, t, q, dd …) met J in Hz. Alles is met de hand te verbeteren.
- Een structuur tekenen (of `.mol`/`.sdf` openen) en het ¹H- en ¹³C-spectrum voorspellen, los of onder je meting.
- Tot acht spectra onder elkaar in één figuur.
- Opslaan als PNG op ware grootte, als SVG, en als tabel (CSV).

## Een spectrum voorspellen

Klik op *Structuur tekenen*. Teken de stof, of open een `.mol`-bestand uit een ander tekenprogramma (SMILES leest het niet). Per atoom zie je de verwachte shift, de marge en de koppeling. Met *¹H in de figuur* komt het voorspelde spectrum onder je meting te staan.

De shifts komen uit een tabel met gemeten waarden van 43.533 structuren uit [nmrshiftdb2](https://www.nmrshiftdb.org). Voor elk koolstofatoom zoekt het programma atomen met dezelfde omgeving, tot drie bindingen ver, en neemt daarvan de mediaan. Om de fout te meten is de tabel eerst gemaakt van 90% van de structuren en geprobeerd op de rest:

| | gemiddelde fout | helft binnen | 80% binnen | 90% binnen |
| --- | --- | --- | --- | --- |
| ¹H (12.724 shifts) | 0,23 ppm | 0,10 ppm | 0,33 ppm | 0,59 ppm |
| ¹³C (49.397 shifts) | 2,3 ppm | 0,9 ppm | 3,4 ppm | 5,9 ppm |

Een stof zat nooit in beide delen, verwante stoffen wel. Bij een ongewone structuur kan de fout dus groter zijn; de kolom *Bindingen* laat dat zien.

- H aan O, N en S wordt niet voorspeld: die plaats hangt af van oplosmiddel, concentratie en water.
- Koppelingen zijn vuistwaarden van de eerste orde (bijvoorbeeld 7 Hz in een keten, 8 Hz naast elkaar op een benzeenring, 17 en 10 Hz over een dubbele binding). Bij stikstof in de ring en bij vijfringen zijn het schattingen. Koppeling met F en P ontbreekt.
- Alleen de getekende bindingen tellen. Ruimtelijke vorm, oplosmiddel en temperatuur niet.
- Een voorspelling die past, bewijst niet dat de structuur klopt.

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent of iets tekent, blokkeert de browser elke verbinding. Het kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Waar je op moet letten

- De schaal van de integralen is een schatting. Typ bij één signaal het juiste aantal H, dan rekent de rest mee.
- Een signaal dat onder het oplosmiddel of water ligt, telt niet mee. Overlappende signalen worden samen één `m`.
- Patronen zijn alleen van de eerste orde. Het programma bepaalt geen structuur en wijst geen signalen toe.
- In ¹³C-spectra zeggen de oppervlakken niets over het aantal koolstoffen; die staan er dus niet bij. Een zwakke piek net boven de ruis kan ruis zijn.
- Controleer de fase altijd. Hangen er pieken naar beneden, schuif dan bij *Fase*.
- Gemaakt voor figuren en oefening, niet gevalideerd voor zaakonderzoek of kwantitatieve NMR.

### Waarmee het is vergeleken

De ruwe signalen van openbare testbestanden zijn doorgerekend en vergeleken met het spectrum dat de meetsoftware ervan maakte. Die bestanden staan niet in deze repository.

| Meting | Overeenkomst (r) |
| --- | --- |
| strychnine, ¹H (Bruker) | 0,9998 |
| ibuprofen, ¹H (Bruker) | 0,9995 |
| cyclosporine, ¹H (Bruker) | 0,995 |
| ibuprofen, ¹³C (Bruker) | 0,984 |

Bij rutine (JEOL) lagen vijf vergeleken ¹H-pieken op dezelfde plaats als in de export van MestReNova. Van Varian was er maar één ruwe meting om te proberen, zonder spectrum om mee te vergelijken. Getest in Chromium; niet in Firefox en Safari.

## Andere programma's

[NMRium](https://github.com/cheminfo/nmrium) is gratis, open source en kan veel meer, ook 2D. Kies dat als je spectra wilt uitwerken of toewijzen. Deze viewer is kleiner: één bestand, in het Nederlands, dat direct een figuur en een tekstregel geeft. Voorspellen kan ook online bij [nmrdb.org](https://www.nmrdb.org) en in [NMRium](https://app.nmrium.com/prediction); die sturen je structuur naar een server. In Python is er [nmrglue](https://nmrglue.readthedocs.io).

## Voor ontwikkelaars

Er zijn geen dependencies. `read.js` leest de bestanden, `calc.js` bevat het rekenwerk, `signals.js` maakt er signalen en tekst van, `figure.js` tekent, `molecule.js` leest en ontleedt structuren, `predict.js` voorspelt, `board.js` en `sketch.js` zijn het tekenbord, `app.js` is de interface, `text.js` bevat de teksten en `example.js` het verzonnen voorbeeld. Het is JavaScript omdat het zo zonder installatie op een school-laptop werkt. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

```
node --test       # tests, alleen met verzonnen gegevens
node build.js     # maakt dist/Nmr-Viewer.html
node data/make-shifts.js <nmrshiftdb2withsignals.sd>   # maakt de tabel shifts.js opnieuw
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js`, schrijf in `notes.md` wat er nieuw is en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt. De updater werkt alleen als de repository openbaar is.

## Licentie

De code staat onder de [MIT-licentie](LICENSE). De tabel `shifts.js` is afgeleid van nmrshiftdb2 en valt onder de [nmrshiftdb2 Database License](data/LICENSE-nmrshiftdb2.txt): *Contains information from nmrshiftdb2 (www.nmrshiftdb.org), which is made available here under the nmrshiftdb2 Database License.* Die licentie vraagt dat je dit ook vermeldt als je een voorspeld spectrum openbaar maakt. Het onderschrift bij de figuur doet dat al.

## Bronnen

- Voorspelde shifts: [nmrshiftdb2](https://www.nmrshiftdb.org), bestand `nmrshiftdb2withsignals.sd` van [SourceForge](https://sourceforge.net/projects/nmrshiftdb2/files/data/).
- Koppelingen: Reich, University of Wisconsin, [NMR-dictaat](https://organicchemistrydata.org/hansreich/resources/nmr/); Rzepa, Imperial College London, [¹H-NMR](https://www.ch.ic.ac.uk/local/organic/nmr_1H.html).

- Shifts van oplosmiddelen en water: Fulmer e.a. (2010), *Organometallics* 29, 2176–2179, [doi:10.1021/om100106e](https://doi.org/10.1021/om100106e).
- Automatische fase: Chen, Weng, Goh en Garland (2002), *J. Magn. Reson.* 158, 164–168, [doi:10.1016/S1090-7807(02)00069-1](https://doi.org/10.1016/S1090-7807(02)00069-1). Komen zwakke lijnen daarmee scheef te staan, dan bepalen de fasen van de lijnen zelf de correctie.
- Basislijn: Eilers (2003), *Anal. Chem.* 75, 3631–3636, [doi:10.1021/ac034173t](https://doi.org/10.1021/ac034173t).
- Vertraging van het digitale filter bij oudere Bruker-apparaten: tabel van Westler en Abildgaard (1996), zoals gebruikt in [nmrglue](https://github.com/jjhelmus/nmrglue).
- JCAMP-DX: Davies en Lampen (1993), *Appl. Spectrosc.* 47, 1093–1099, [doi:10.1366/0003702934067874](https://doi.org/10.1366/0003702934067874).
