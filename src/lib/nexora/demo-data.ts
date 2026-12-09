import type { Business, Category, ModuleDef } from "./types";

// DÉMO — every business, price and record below is fictional (Kinshasa).
const u = (id: string, w = 1200) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=75`;
export const photos = {
  hero: u("photo-1414235077428-338989a2e8c0", 1600),
  restaurant: u("photo-1517248135467-4c7edcad34c4"),
  hotel: u("photo-1566073771259-6a8506099945"),
  apartment: u("photo-1502672260266-1c1ef2d93688"),
  beauty: u("photo-1560066984-138dadb4c035"),
};

export const categoryLabels: Record<Category, string> = {
  restaurant: "Restaurant",
  hotel: "Hôtel",
  apartment: "Appartement meublé",
  beauty: "Salon de beauté",
};

export const businesses: Business[] = [
  { id: "b1", name: "Le Jardin du Fleuve (démo)", category: "restaurant", commune: "Gombe", address: "12 av. Fictive, Gombe, Kinshasa", phone: "+243 000 000 001", hours: "Lun–Dim · 11h00–23h00", status: "approved", active: true, image: photos.restaurant, tagline: "Cuisine congolaise et grillades" },
  { id: "b2", name: "Hôtel Mont Ngaliema (démo)", category: "hotel", commune: "Ngaliema", address: "4 bd Exemple, Ngaliema, Kinshasa", phone: "+243 000 000 002", hours: "Réception 24h/24", status: "approved", active: true, image: photos.hotel, tagline: "Hôtel d'affaires 4 étoiles" },
  { id: "b3", name: "Résidences Lingwala (démo)", category: "apartment", commune: "Lingwala", address: "8 rue Modèle, Lingwala, Kinshasa", phone: "+243 000 000 003", hours: "Accueil 8h00–20h00", status: "approved", active: true, image: photos.apartment, tagline: "Appartements meublés court et moyen séjour" },
  { id: "b4", name: "Salon Éclat de Limete (démo)", category: "beauty", commune: "Limete", address: "21 av. Test, Limete, Kinshasa", phone: "+243 000 000 004", hours: "Mar–Sam · 9h00–19h00", status: "pending", active: true, image: photos.beauty, tagline: "Coiffure, onglerie et soins" },
];

const S_RES = ["En attente", "Confirmée", "Terminée", "Annulée"];

export const modulesByCategory: Record<Category, ModuleDef[]> = {
  restaurant: [
    { id: "reservations", label: "Réservations", description: "Demandes de table reçues via WhatsApp et le tableau de bord.", statusKey: "statut", statuses: S_RES, filterKey: "statut", bookingRule: "table",
      columns: [{ key: "client", label: "Client" }, { key: "date", label: "Date" }, { key: "heure", label: "Heure" }, { key: "couverts", label: "Couverts" }, { key: "table", label: "Table" }, { key: "statut", label: "Statut", format: "status" }],
      fields: [{ key: "client", label: "Nom du client", type: "text", required: true }, { key: "date", label: "Date", type: "date", required: true }, { key: "heure", label: "Heure", type: "time", required: true }, { key: "couverts", label: "Couverts", type: "number", required: true }, { key: "table", label: "Table", type: "select", options: ["T1", "T2", "T3", "T4", "Terrasse 1"], required: true }],
      rows: [
        { id: "r1", client: "Client démo A.", date: "2026-12-10", heure: "19:30", couverts: 4, table: "T2", statut: "En attente" },
        { id: "r2", client: "Client démo B.", date: "2026-12-10", heure: "20:00", couverts: 2, table: "T1", statut: "Confirmée" },
        { id: "r3", client: "Client démo C.", date: "2026-12-11", heure: "13:00", couverts: 6, table: "Terrasse 1", statut: "Confirmée" },
      ] },
    { id: "tables", label: "Tables", description: "Capacité utilisée pour valider chaque réservation.", statusKey: "etat", statuses: ["Disponible", "Occupée", "Hors service"],
      columns: [{ key: "nom", label: "Table" }, { key: "capacite", label: "Capacité" }, { key: "zone", label: "Zone" }, { key: "etat", label: "État", format: "status" }],
      fields: [{ key: "nom", label: "Nom", type: "text", required: true }, { key: "capacite", label: "Capacité", type: "number", required: true }, { key: "zone", label: "Zone", type: "select", options: ["Salle", "Terrasse", "Salon privé"] }],
      rows: [
        { id: "t1", nom: "T1", capacite: 2, zone: "Salle", etat: "Disponible" },
        { id: "t2", nom: "T2", capacite: 4, zone: "Salle", etat: "Occupée" },
        { id: "t3", nom: "T3", capacite: 4, zone: "Salle", etat: "Disponible" },
        { id: "t4", nom: "T4", capacite: 6, zone: "Salon privé", etat: "Disponible" },
        { id: "t5", nom: "Terrasse 1", capacite: 8, zone: "Terrasse", etat: "Disponible" },
      ] },
    { id: "menu", label: "Menu", description: "Seuls ces plats et prix peuvent être cités par l'assistant.", statusKey: "dispo", statuses: ["Disponible", "Épuisé"], filterKey: "categorie",
      columns: [{ key: "plat", label: "Plat" }, { key: "categorie", label: "Catégorie" }, { key: "prix", label: "Prix", format: "money" }, { key: "dispo", label: "Disponibilité", format: "status" }],
      fields: [{ key: "plat", label: "Nom du plat", type: "text", required: true }, { key: "categorie", label: "Catégorie", type: "select", options: ["Entrées", "Plats", "Desserts", "Boissons"] }, { key: "prix", label: "Prix (USD)", type: "number", required: true }],
      rows: [
        { id: "m1", plat: "Moambe de poulet", categorie: "Plats", prix: 14, dispo: "Disponible" },
        { id: "m2", plat: "Liboke de poisson", categorie: "Plats", prix: 18, dispo: "Disponible" },
        { id: "m3", plat: "Pondu et chikwangue", categorie: "Plats", prix: 9, dispo: "Épuisé" },
        { id: "m4", plat: "Beignets maison", categorie: "Desserts", prix: 5, dispo: "Disponible" },
        { id: "m5", plat: "Jus de gingembre", categorie: "Boissons", prix: 3, dispo: "Disponible" },
      ] },
    { id: "orders", label: "Commandes", description: "Livraison, à emporter ou sur place.", statusKey: "statut", statuses: ["Reçue", "En préparation", "Prête", "Livrée", "Annulée"], filterKey: "mode",
      columns: [{ key: "ref", label: "Réf." }, { key: "client", label: "Client" }, { key: "mode", label: "Mode" }, { key: "articles", label: "Articles" }, { key: "total", label: "Total", format: "money" }, { key: "statut", label: "Statut", format: "status" }],
      fields: [{ key: "client", label: "Client", type: "text", required: true }, { key: "mode", label: "Mode", type: "select", options: ["Livraison", "À emporter", "Sur place"], required: true }, { key: "articles", label: "Articles", type: "text" }, { key: "total", label: "Total (USD)", type: "number" }],
      rows: [
        { id: "o1", ref: "CMD-1042", client: "Client démo D.", mode: "Livraison", articles: "2× Moambe", total: 28, statut: "En préparation" },
        { id: "o2", ref: "CMD-1043", client: "Client démo E.", mode: "À emporter", articles: "1× Liboke", total: 18, statut: "Reçue" },
        { id: "o3", ref: "CMD-1044", client: "Client démo F.", mode: "Sur place", articles: "3× Beignets", total: 15, statut: "Livrée" },
      ] },
  ],
  hotel: [
    { id: "rooms", label: "Types de chambres", description: "Tarifs, équipements et inventaire par type.", statusKey: "etat", statuses: ["Publiée", "Masquée"],
      columns: [{ key: "type", label: "Type" }, { key: "tarif", label: "Tarif / nuit", format: "money" }, { key: "inventaire", label: "Inventaire" }, { key: "equipements", label: "Équipements" }, { key: "etat", label: "État", format: "status" }],
      fields: [{ key: "type", label: "Type", type: "text", required: true }, { key: "tarif", label: "Tarif / nuit (USD)", type: "number", required: true }, { key: "inventaire", label: "Nombre de chambres", type: "number", required: true }, { key: "equipements", label: "Équipements", type: "text" }],
      rows: [
        { id: "h1", type: "Standard", tarif: 120, inventaire: 2, equipements: "Wi-Fi, clim., TV", etat: "Publiée" },
        { id: "h2", type: "Deluxe", tarif: 180, inventaire: 1, equipements: "Wi-Fi, clim., minibar, vue fleuve", etat: "Publiée" },
        { id: "h3", type: "Suite", tarif: 320, inventaire: 1, equipements: "Salon, baignoire, petit-déj. inclus", etat: "Masquée" },
      ] },
    { id: "bookings", label: "Réservations", description: "Validées automatiquement contre l'inventaire enregistré.", statusKey: "statut", statuses: ["En attente", "Confirmée", "Arrivée effectuée", "Départ effectué", "Annulée"], filterKey: "statut", bookingRule: "room",
      columns: [{ key: "client", label: "Client" }, { key: "chambre", label: "Chambre" }, { key: "arrivee", label: "Arrivée" }, { key: "depart", label: "Départ" }, { key: "statut", label: "Statut", format: "status" }],
      fields: [{ key: "client", label: "Client", type: "text", required: true }, { key: "chambre", label: "Type de chambre", type: "select", options: ["Standard", "Deluxe", "Suite"], required: true }, { key: "arrivee", label: "Arrivée", type: "date", required: true }, { key: "depart", label: "Départ", type: "date", required: true }],
      rows: [
        { id: "hb1", client: "Client démo G.", chambre: "Deluxe", arrivee: "2026-12-10", depart: "2026-12-13", statut: "Confirmée" },
        { id: "hb2", client: "Client démo H.", chambre: "Standard", arrivee: "2026-12-09", depart: "2026-12-11", statut: "Arrivée effectuée" },
        { id: "hb3", client: "Client démo I.", chambre: "Suite", arrivee: "2026-12-18", depart: "2026-12-20", statut: "En attente" },
      ] },
    { id: "rules", label: "Conditions d'annulation", description: "Règles communiquées telles quelles aux clients.",
      columns: [{ key: "regle", label: "Règle" }, { key: "detail", label: "Détail" }],
      fields: [{ key: "regle", label: "Règle", type: "text", required: true }, { key: "detail", label: "Détail", type: "textarea" }],
      rows: [
        { id: "c1", regle: "Annulation gratuite", detail: "Jusqu'à 48 h avant l'arrivée." },
        { id: "c2", regle: "Annulation tardive", detail: "Première nuit facturée (paiement non connecté en démo)." },
        { id: "c3", regle: "Arrivée / départ", detail: "Arrivée dès 14h00, départ avant 11h00." },
      ] },
  ],
  apartment: [
    { id: "listings", label: "Logements", description: "Chaque logement a ses propres prix, capacité et règles.", statusKey: "etat", statuses: ["Publié", "Masqué"],
      columns: [{ key: "nom", label: "Logement" }, { key: "chambres", label: "Chambres" }, { key: "capacite", label: "Capacité" }, { key: "nuit", label: "Nuit", format: "money" }, { key: "semaine", label: "Semaine", format: "money" }, { key: "caution", label: "Caution", format: "money" }, { key: "etat", label: "État", format: "status" }],
      fields: [{ key: "nom", label: "Nom", type: "text", required: true }, { key: "chambres", label: "Chambres", type: "number" }, { key: "capacite", label: "Capacité", type: "number" }, { key: "nuit", label: "Prix / nuit (USD)", type: "number", required: true }, { key: "semaine", label: "Prix / semaine (USD)", type: "number" }, { key: "caution", label: "Caution (USD)", type: "number" }],
      rows: [
        { id: "a1", nom: "Studio Fleuve", chambres: 1, capacite: 2, nuit: 75, semaine: 450, caution: 150, etat: "Publié" },
        { id: "a2", nom: "Appartement Kasa-Vubu", chambres: 2, capacite: 4, nuit: 110, semaine: 690, caution: 250, etat: "Publié" },
        { id: "a3", nom: "Penthouse Lingwala", chambres: 3, capacite: 6, nuit: 190, semaine: 1150, caution: 400, etat: "Masqué" },
      ] },
    { id: "bookings", label: "Réservations", description: "Un logement ne peut être réservé deux fois sur les mêmes nuits.", statusKey: "statut", statuses: ["En attente", "Confirmée", "Terminée", "Annulée"], filterKey: "statut", bookingRule: "listing",
      columns: [{ key: "client", label: "Client" }, { key: "logement", label: "Logement" }, { key: "arrivee", label: "Arrivée" }, { key: "depart", label: "Départ" }, { key: "statut", label: "Statut", format: "status" }],
      fields: [{ key: "client", label: "Client", type: "text", required: true }, { key: "logement", label: "Logement", type: "select", options: ["Studio Fleuve", "Appartement Kasa-Vubu", "Penthouse Lingwala"], required: true }, { key: "arrivee", label: "Arrivée", type: "date", required: true }, { key: "depart", label: "Départ", type: "date", required: true }],
      rows: [
        { id: "ab1", client: "Client démo J.", logement: "Studio Fleuve", arrivee: "2026-12-12", depart: "2026-12-19", statut: "Confirmée" },
        { id: "ab2", client: "Client démo K.", logement: "Appartement Kasa-Vubu", arrivee: "2026-12-20", depart: "2026-12-27", statut: "En attente" },
      ] },
    { id: "rules", label: "Règlement intérieur", description: "Règles transmises aux voyageurs avant confirmation.",
      columns: [{ key: "regle", label: "Règle" }, { key: "detail", label: "Détail" }],
      fields: [{ key: "regle", label: "Règle", type: "text", required: true }, { key: "detail", label: "Détail", type: "textarea" }],
      rows: [
        { id: "ar1", regle: "Fêtes", detail: "Non autorisées." },
        { id: "ar2", regle: "Caution", detail: "Restituée sous 72 h après état des lieux." },
        { id: "ar3", regle: "Animaux", detail: "Sur demande uniquement." },
      ] },
  ],
  beauty: [
    { id: "services", label: "Prestations", description: "Durées et prix utilisés pour générer les créneaux.", filterKey: "categorie", statusKey: "etat", statuses: ["Active", "Inactive"],
      columns: [{ key: "service", label: "Prestation" }, { key: "categorie", label: "Catégorie" }, { key: "duree", label: "Durée (min)" }, { key: "prix", label: "Prix", format: "money" }, { key: "etat", label: "État", format: "status" }],
      fields: [{ key: "service", label: "Prestation", type: "text", required: true }, { key: "categorie", label: "Catégorie", type: "select", options: ["Coiffure", "Onglerie", "Soins"] }, { key: "duree", label: "Durée (min)", type: "number", required: true }, { key: "prix", label: "Prix (USD)", type: "number", required: true }],
      rows: [
        { id: "s1", service: "Tresses africaines", categorie: "Coiffure", duree: 180, prix: 35, etat: "Active" },
        { id: "s2", service: "Brushing", categorie: "Coiffure", duree: 45, prix: 12, etat: "Active" },
        { id: "s3", service: "Pose gel", categorie: "Onglerie", duree: 60, prix: 20, etat: "Active" },
        { id: "s4", service: "Soin du visage", categorie: "Soins", duree: 50, prix: 25, etat: "Inactive" },
      ] },
    { id: "staff", label: "Équipe & horaires", description: "Chaque créneau est rattaché à un membre de l'équipe.", statusKey: "etat", statuses: ["Présente", "En congé"],
      columns: [{ key: "nom", label: "Nom" }, { key: "specialite", label: "Spécialité" }, { key: "horaires", label: "Horaires" }, { key: "etat", label: "État", format: "status" }],
      fields: [{ key: "nom", label: "Nom", type: "text", required: true }, { key: "specialite", label: "Spécialité", type: "text" }, { key: "horaires", label: "Horaires", type: "text" }],
      rows: [
        { id: "st1", nom: "Grace (démo)", specialite: "Coiffure", horaires: "Mar–Sam 9h–17h", etat: "Présente" },
        { id: "st2", nom: "Divine (démo)", specialite: "Onglerie", horaires: "Mar–Ven 10h–19h", etat: "Présente" },
        { id: "st3", nom: "Ruth (démo)", specialite: "Soins", horaires: "Sam 9h–19h", etat: "En congé" },
      ] },
    { id: "appointments", label: "Rendez-vous", description: "Un membre de l'équipe ne peut avoir deux rendez-vous au même créneau.", statusKey: "statut", statuses: S_RES, filterKey: "statut", bookingRule: "slot",
      columns: [{ key: "client", label: "Client" }, { key: "service", label: "Prestation" }, { key: "employe", label: "Avec" }, { key: "date", label: "Date" }, { key: "heure", label: "Heure" }, { key: "statut", label: "Statut", format: "status" }],
      fields: [{ key: "client", label: "Client", type: "text", required: true }, { key: "service", label: "Prestation", type: "select", options: ["Tresses africaines", "Brushing", "Pose gel"], required: true }, { key: "employe", label: "Avec", type: "select", options: ["Grace (démo)", "Divine (démo)"], required: true }, { key: "date", label: "Date", type: "date", required: true }, { key: "heure", label: "Heure", type: "select", options: ["09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"], required: true }],
      rows: [
        { id: "ap1", client: "Cliente démo L.", service: "Tresses africaines", employe: "Grace (démo)", date: "2026-12-10", heure: "10:00", statut: "Confirmée" },
        { id: "ap2", client: "Cliente démo M.", service: "Pose gel", employe: "Divine (démo)", date: "2026-12-10", heure: "14:00", statut: "En attente" },
      ] },
  ],
};

export const kpisByCategory: Record<Category, { label: string; value: string; delta: string }[]> = {
  restaurant: [{ label: "Réservations (7 j)", value: "48", delta: "+12 %" }, { label: "Commandes (7 j)", value: "131", delta: "+8 %" }, { label: "Panier moyen", value: "21 USD", delta: "+3 %" }, { label: "Taux d'occupation", value: "72 %", delta: "+5 pts" }],
  hotel: [{ label: "Taux d'occupation", value: "68 %", delta: "+4 pts" }, { label: "Arrivées aujourd'hui", value: "6", delta: "" }, { label: "Départs aujourd'hui", value: "4", delta: "" }, { label: "Prix moyen / nuit", value: "164 USD", delta: "+2 %" }],
  apartment: [{ label: "Nuits réservées (30 j)", value: "52", delta: "+9 %" }, { label: "Logements publiés", value: "2 / 3", delta: "" }, { label: "Séjour moyen", value: "6,2 nuits", delta: "+0,8" }, { label: "Demandes en attente", value: "3", delta: "" }],
  beauty: [{ label: "Rendez-vous (7 j)", value: "64", delta: "+15 %" }, { label: "Taux de remplissage", value: "81 %", delta: "+6 pts" }, { label: "Prestation phare", value: "Tresses", delta: "" }, { label: "Absences clients", value: "3 %", delta: "−1 pt" }],
};

export const analytics = {
  weekly: [
    { jour: "Lun", impressions: 420, vues: 180, conversations: 64, demandes: 22, confirmations: 17 },
    { jour: "Mar", impressions: 460, vues: 205, conversations: 71, demandes: 25, confirmations: 19 },
    { jour: "Mer", impressions: 510, vues: 230, conversations: 80, demandes: 29, confirmations: 23 },
    { jour: "Jeu", impressions: 495, vues: 214, conversations: 76, demandes: 27, confirmations: 21 },
    { jour: "Ven", impressions: 640, vues: 300, conversations: 102, demandes: 38, confirmations: 31 },
    { jour: "Sam", impressions: 720, vues: 342, conversations: 118, demandes: 44, confirmations: 36 },
    { jour: "Dim", impressions: 590, vues: 260, conversations: 95, demandes: 33, confirmations: 26 },
  ],
  topSearches: ["dîner Gombe ce soir", "terrasse pour 6", "livraison poulet moambe", "restaurant ouvert dimanche", "brunch Kinshasa"],
  noResult: ["restaurant halal Kintambo", "rooftop avec DJ", "menu végan livré à Masina"],
};
