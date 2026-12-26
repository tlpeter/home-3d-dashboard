/* The texts of the panel in other languages. The English text is the key. */
const nl = {
  "House": "Huis", "Rooms": "Kamers", "Climate": "Klimaat", "Cameras": "Camera's", "Music": "Muziek", "Outside": "Buiten", "All": "Alles", "Pages": "Pagina's", "Floor": "Verdieping", "Room": "Kamer",
  "Lights": "Verlichting", "Switches": "Schakelaars", "Camera": "Camera", "Picture": "Beeld", "Brightness": "Helderheid", "Speed": "Snelheid", "Position": "Stand", "Volume": "Volume",
  "On": "Aan", "Off": "Uit", "{on} of {all} on": "{on} van {all} aan", "{all} devices, off": "{all} apparaten, uit", "Not available": "Niet bereikbaar", "Closed": "Dicht", "{n}% open": "{n}% open", "Open": "Open", "Stop": "Stop", "Close": "Dicht",
  "Now {t}°": "Nu {t}°", "Cooler": "Kouder", "Warmer": "Warmer", "Play": "Afspelen", "Pause": "Pauze", "Lights off": "Lampen uit", "No lights": "Geen lampen", "No devices": "Geen apparaten",
  "Turn left": "Draai naar links", "Turn right": "Draai naar rechts", "Open the Home Assistant menu": "Open het menu van Home Assistant", "3D view of the house. Drag to turn.": "Het huis in 3D. Sleep om te draaien.",
  "Loading your home…": "Je huis wordt geladen…", "Try again": "Opnieuw proberen", "Your house file has a mistake": "Er zit een fout in je huisbestand", "This does not work now": "Dit lukt nu niet",
  "Only an admin can open this dashboard.": "Alleen een beheerder kan dit dashboard openen.", "The house could not be loaded.": "Het huis kon niet worden geladen.",
  "This is a made-up example house. Add your own house file to see your home here.": "Dit is een verzonnen voorbeeldhuis. Voeg je eigen huisbestand toe om je eigen huis te zien.",
  "Choose devices": "Apparaten kiezen", "Search all devices": "Zoek in alle apparaten", "Save": "Opslaan", "Cancel": "Annuleren", "Back to standard": "Terug naar standaard", "Nothing found.": "Niets gevonden.",
  "This only changes what you see here. Nothing changes in the areas of Home Assistant.": "Dit verandert alleen wat je hier ziet. De gebieden in Home Assistant blijven zoals ze zijn.",
  "And {n} more. Type more letters to find them.": "En nog {n}. Typ meer letters om ze te vinden.", "The devices could not be saved.": "De apparaten konden niet worden opgeslagen.",
  "Import a house": "Huis importeren", "Importing…": "Bezig met importeren…", "The house could not be imported.": "Het huis kon niet worden geïmporteerd.",
  "The photo of the ground was not found: {name}. Put it next to the house file.": "De luchtfoto is niet gevonden: {name}. Zet hem naast het huisbestand.",
  "The 3D view does not work on this device": "Het 3D-beeld werkt niet op dit apparaat", "You can use every room from the Rooms page.": "Op de pagina Kamers kun je alle kamers bedienen.", "Open Rooms": "Open Kamers",
  "No picture": "Geen beeld", "Open live view": "Live meekijken", "Renewed every 10 seconds. Tap for live view.": "Ververst elke 10 seconden. Tik om live mee te kijken.",
  "Home Assistant has no {name}.": "Home Assistant kent {name} niet.", "This camera is not linked to Home Assistant. Add its entity in the house file.": "Deze camera is niet gekoppeld aan Home Assistant. Zet zijn entiteit in het huisbestand.",
  "No devices here yet": "Hier zijn nog geen apparaten", "Give this room an area in the house file.": "Geef deze kamer een gebied in het huisbestand.",
  "Add devices to the area “{name}” in Home Assistant, or choose another area for this room in the house file.": "Voeg in Home Assistant apparaten toe aan het gebied “{name}”, of kies in het huisbestand een ander gebied voor deze kamer.",
  "There is nothing here yet.": "Hier is nog niets.",
};
const words = { nl };

/* Texts for one language: t("Now {t}°", { t: 20 }). */
export function translator(language) {
  const known = words[String(language || "en").split("-")[0]] || {};
  return (text, values = {}) => Object.entries(values).reduce((s, [key, v]) => s.replaceAll(`{${key}}`, v), known[text] || text);
}
export { words };
