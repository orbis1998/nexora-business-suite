-- Demo establishments across Kinshasa communes for end-to-end booking tests.
-- Names prefixed with [DEMO]. Offer photos use public HTTPS URLs (Web App + WhatsApp pass-through).

delete from public.businesses where name like '[DEMO] %';

insert into public.businesses (
  id, name, category, tagline, hours_text, timezone, status, active, assistant_instructions
) values
(
  'a1111111-1111-4111-8111-111111111101',
  '[DEMO] Maison du Fleuve',
  'restaurant',
  'Cuisine congolaise contemporaine face au fleuve',
  'Mar–Dim 11h–23h · Cuisine jusqu''à 22h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Établissement fictif de test. Proposer d''abord les plats signature. Table ou commande via la Web App uniquement.'
),
(
  'a1111111-1111-4111-8111-111111111102',
  '[DEMO] Braises de Kalamu',
  'restaurant',
  'Grillades et accompagnements en terrasse',
  'Tous les jours 12h–00h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Mettre en avant les grillades et les formules à partager. Réservation de table via Web App.'
),
(
  'a1111111-1111-4111-8111-111111111103',
  '[DEMO] Pasta Limete',
  'restaurant',
  'Pasta fraîche et pizzas au feu de bois',
  'Lun–Dim 11h–22h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Proposer emporter ou livraison. Tables pour groupes jusqu''à 10.'
),
(
  'a1111111-1111-4111-8111-111111111104',
  '[DEMO] Terrasse Bandal',
  'restaurant',
  'Cuisine du marché, poisson et jus naturels',
  'Mer–Lun 10h–22h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Indiquer les plats du jour. Commande et table via Web App.'
),
(
  'b1111111-1111-4111-8111-111111111101',
  '[DEMO] Hôtel Palmier Ngaliema',
  'hotel',
  'Chambres climatisées, jardin et petit-déjeuner',
  'Réception 24h/24 · Arrivée 14h · Départ 11h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Demander dates d''arrivée et de départ, puis ouvrir le catalogue Web App.'
),
(
  'b1111111-1111-4111-8111-111111111102',
  '[DEMO] Riviera Business Hotel',
  'hotel',
  'Hôtel d''affaires au cœur de Gombe',
  'Réception 24h/24 · Arrivée 13h · Départ 12h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Mettre en avant Wi-Fi, petit-déjeuner et salle de réunion.'
),
(
  'c1111111-1111-4111-8111-111111111101',
  '[DEMO] Résidence Mont-Bleu',
  'apartment',
  'Appartements et villa meublés à Mont-Ngafula',
  'Arrivées 14h–20h · Départs avant 11h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Préciser nombre de nuits et voyageurs, puis ouvrir le catalogue Web App.'
),
(
  'c1111111-1111-4111-8111-111111111102',
  '[DEMO] Studios Kintambo Plaza',
  'apartment',
  'Studios et appartements modernes proches des commodités',
  'Arrivées 13h–21h · Départs avant 11h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Idéal courts séjours. Mentionner ménage en option.'
),
(
  'd1111111-1111-4111-8111-111111111101',
  '[DEMO] Atelier Coiffure Lemba',
  'beauty',
  'Coupes, tresses et soins capillaires',
  'Mar–Sam 09h–19h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Proposer une prestation puis un créneau via la Web App.'
),
(
  'd1111111-1111-4111-8111-111111111102',
  '[DEMO] Glow Spa Masina',
  'beauty',
  'Spa, manucure et maquillage événementiel',
  'Mer–Dim 10h–20h',
  'Africa/Kinshasa',
  'approved',
  true,
  'Mettre en avant les forfaits duo et le maquillage.'
);

insert into public.business_locations (business_id, address, commune, city, country, latitude, longitude) values
('a1111111-1111-4111-8111-111111111101', '12 Avenue du Port, Gombe', 'Gombe', 'Kinshasa', 'RD Congo', -4.3012, 15.3125),
('a1111111-1111-4111-8111-111111111102', '88 Boulevard Lumumba, Kalamu', 'Kalamu', 'Kinshasa', 'RD Congo', -4.3410, 15.3188),
('a1111111-1111-4111-8111-111111111103', '45 Avenue de la Libération, Limete', 'Limete', 'Kinshasa', 'RD Congo', -4.3516, 15.3442),
('a1111111-1111-4111-8111-111111111104', '17 Avenue Lubumbashi, Bandalungwa', 'Bandalungwa', 'Kinshasa', 'RD Congo', -4.3388, 15.2864),
('b1111111-1111-4111-8111-111111111101', '9 Avenue de l''Université, Ngaliema', 'Ngaliema', 'Kinshasa', 'RD Congo', -4.3275, 15.2611),
('b1111111-1111-4111-8111-111111111102', '3 Avenue de la Justice, Gombe', 'Gombe', 'Kinshasa', 'RD Congo', -4.3058, 15.3072),
('c1111111-1111-4111-8111-111111111101', 'Quartier Kimwenza, Mont-Ngafula', 'Mont-Ngafula', 'Kinshasa', 'RD Congo', -4.4167, 15.2833),
('c1111111-1111-4111-8111-111111111102', '22 Avenue Kasa-Vubu, Kintambo', 'Kintambo', 'Kinshasa', 'RD Congo', -4.3264, 15.2748),
('d1111111-1111-4111-8111-111111111101', '5 Avenue By-Pass, Lemba', 'Lemba', 'Kinshasa', 'RD Congo', -4.3921, 15.3284),
('d1111111-1111-4111-8111-111111111102', 'Marché de Masina, Masina', 'Masina', 'Kinshasa', 'RD Congo', -4.3833, 15.3917);

insert into public.business_contacts (business_id, phone, email) values
('a1111111-1111-4111-8111-111111111101', '+243810000101', 'fleuve@demo.nexora.local'),
('a1111111-1111-4111-8111-111111111102', '+243810000102', 'braises@demo.nexora.local'),
('a1111111-1111-4111-8111-111111111103', '+243810000103', 'pasta@demo.nexora.local'),
('a1111111-1111-4111-8111-111111111104', '+243810000104', 'bandal@demo.nexora.local'),
('b1111111-1111-4111-8111-111111111101', '+243810000201', 'palmier@demo.nexora.local'),
('b1111111-1111-4111-8111-111111111102', '+243810000202', 'riviera@demo.nexora.local'),
('c1111111-1111-4111-8111-111111111101', '+243810000301', 'montbleu@demo.nexora.local'),
('c1111111-1111-4111-8111-111111111102', '+243810000302', 'kintambo@demo.nexora.local'),
('d1111111-1111-4111-8111-111111111101', '+243810000401', 'lemba@demo.nexora.local'),
('d1111111-1111-4111-8111-111111111102', '+243810000402', 'glow@demo.nexora.local');

insert into public.business_notes (business_id, kind, title, body) values
('a1111111-1111-4111-8111-111111111101', 'house_rule', 'Tenue correcte', 'Tenue correcte exigée le soir. Enfants bienvenus jusqu''à 21h.'),
('a1111111-1111-4111-8111-111111111101', 'cancellation', 'Annulation table', 'Annulation gratuite jusqu''à 3 heures avant le créneau.'),
('a1111111-1111-4111-8111-111111111102', 'house_rule', 'Terrasse', 'La terrasse peut fermer en cas de forte pluie. Report possible le jour même.'),
('a1111111-1111-4111-8111-111111111103', 'note', 'Livraison', 'Livraison Limete, Gombe et Lingwala. Frais selon quartier, confirmés par l''établissement.'),
('a1111111-1111-4111-8111-111111111104', 'house_rule', 'Paiement', 'Paiement sur place en USD ou Mobile Money après confirmation.'),
('b1111111-1111-4111-8111-111111111101', 'house_rule', 'Arrivée', 'Arrivée à partir de 14h. Pièce d''identité demandée à la réception.'),
('b1111111-1111-4111-8111-111111111101', 'cancellation', 'Annulation séjour', 'Annulation gratuite jusqu''à 48 heures avant l''arrivée.'),
('b1111111-1111-4111-8111-111111111102', 'house_rule', 'Caution', 'Empreinte ou caution de 50 USD à l''arrivée, restituée au départ.'),
('c1111111-1111-4111-8111-111111111101', 'house_rule', 'Caution logement', 'Caution restituée sous 48 heures après l''état des lieux de sortie.'),
('c1111111-1111-4111-8111-111111111102', 'note', 'Ménage', 'Ménage de fin de séjour inclus. Ménage quotidien en option payante.'),
('d1111111-1111-4111-8111-111111111101', 'cancellation', 'Retard', 'Au-delà de 20 minutes de retard, le créneau peut être reporté.'),
('d1111111-1111-4111-8111-111111111102', 'house_rule', 'Hygiène', 'Merci d''arriver démaquillée pour les soins du visage.');

insert into public.restaurant_tables (business_id, name, capacity, zone, state) values
('a1111111-1111-4111-8111-111111111101', 'Terrasse 1', 4, 'extérieur', 'available'),
('a1111111-1111-4111-8111-111111111101', 'Salon 2', 8, 'intérieur', 'available'),
('a1111111-1111-4111-8111-111111111101', 'Table fleuve', 2, 'véranda', 'available'),
('a1111111-1111-4111-8111-111111111102', 'Grill A', 6, 'terrasse', 'available'),
('a1111111-1111-4111-8111-111111111102', 'Grill B', 10, 'terrasse', 'available'),
('a1111111-1111-4111-8111-111111111103', 'Salle', 4, 'salle', 'available'),
('a1111111-1111-4111-8111-111111111103', 'Famille', 10, 'salle', 'available'),
('a1111111-1111-4111-8111-111111111104', 'Bandal 1', 4, 'salle', 'available'),
('a1111111-1111-4111-8111-111111111104', 'Bandal 2', 6, 'cour', 'available');

insert into public.menu_items (
  business_id, name, category, description, price_cents, available, image_path, gallery_paths, offer_options
) values
('a1111111-1111-4111-8111-111111111101', 'Poisson braisé à la moambé', 'Plats', 'Capitaine braisé, sauce moambé, riz et plantain', 1800, true, 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=80', '["https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=80"]'::jsonb, '[{"id":"extra-plantain","name":"Plantain supplémentaire","kind":"extra","price_cents":300,"pricing_mode":"per_item","max_qty":3},{"id":"sans-piment","name":"Sans piment","kind":"variant","price_cents":0,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('a1111111-1111-4111-8111-111111111101', 'Poulet mayi ya mboka', 'Plats', 'Poulet mijoté aux épices locales, fufu ou riz', 1500, true, 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[{"id":"fufu","name":"Avec fufu","kind":"variant","price_cents":0,"pricing_mode":"fixed","max_qty":1},{"id":"riz","name":"Avec riz","kind":"variant","price_cents":0,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('a1111111-1111-4111-8111-111111111101', 'Liboke de poisson', 'Plats', 'Poisson en papillote de feuilles, légumes locaux', 1700, true, 'https://images.unsplash.com/photo-1467003909585-2f8a72700288?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111101', 'Jus de bissap maison', 'Boissons', 'Bissap frais sucré, menthe', 400, true, 'https://images.unsplash.com/photo-1544145945-f90425316c8c?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111102', 'Brochettes mixtes', 'Grillades', 'Bœuf, poulet et chèvre, marinade maison', 2200, true, 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[{"id":"double","name":"Portion double","kind":"extra","price_cents":900,"pricing_mode":"per_item","max_qty":2}]'::jsonb),
('a1111111-1111-4111-8111-111111111102', 'Poulet braisé entier', 'Grillades', 'Poulet entier mariné, piment et oignons', 1600, true, 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111102', 'Plantains frits', 'Accompagnements', 'Banane plantain croustillante', 600, true, 'https://images.unsplash.com/photo-1601004890684-d8cbf643f5f2?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111102', 'Frites de patate douce', 'Accompagnements', 'Patate douce frite, sauce maison', 500, true, 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111103', 'Pizza Quattro Formaggi', 'Pizzas', 'Mozzarella, gorgonzola, parmesan, chèvre', 1600, true, 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[{"id":"bord-fromage","name":"Bord farci fromage","kind":"extra","price_cents":400,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('a1111111-1111-4111-8111-111111111103', 'Pizza margherita', 'Pizzas', 'Tomate, mozzarella, basilic', 1200, true, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111103', 'Penne arrabbiata', 'Pasta', 'Penne, sauce tomate épicée, basilic', 1200, true, 'https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[{"id":"poulet","name":"Ajouter poulet","kind":"extra","price_cents":500,"pricing_mode":"per_item","max_qty":1}]'::jsonb),
('a1111111-1111-4111-8111-111111111103', 'Tiramisu', 'Desserts', 'Mascarpone, café, cacao', 700, true, 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111104', 'Capitaine frit', 'Plats', 'Capitaine frit, chikwangue et légumes', 1900, true, 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111104', 'Pondu au poisson', 'Plats', 'Feuilles de manioc, poisson fumé, huile de palme', 1400, true, 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb),
('a1111111-1111-4111-8111-111111111104', 'Jus de gingembre', 'Boissons', 'Gingembre frais, citron, miel', 350, true, 'https://images.unsplash.com/photo-1544145945-f90425316c8c?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, '[]'::jsonb);

insert into public.room_types (
  business_id, name, description, nightly_cents, inventory, capacity, beds, amenities, conditions, published, image_path, gallery_paths, subcategory, structured_attributes, offer_options
) values
('b1111111-1111-4111-8111-111111111101', 'Chambre Jardin', 'Lit queen, climatisation, petit balcon sur jardin', 6500, 6, 2, '1 lit queen', 'wifi, ac, parking', 'Non fumeur. Animaux non admis.', true, 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'room', '{"has_ac":true,"has_wifi":true,"has_parking":true,"has_breakfast":true}'::jsonb, '[{"id":"breakfast","name":"Petit-déjeuner","kind":"extra","price_cents":800,"pricing_mode":"per_guest_night","max_qty":2},{"id":"late-checkout","name":"Late check-out 14h","kind":"extra","price_cents":1500,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('b1111111-1111-4111-8111-111111111101', 'Suite Palmier', 'Salon séparé, baignoire, vue jardin', 12000, 2, 3, '1 king + canapé-lit', 'wifi, ac, parking, baignoire', 'Petit-déjeuner inclus.', true, 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'suite', '{"has_ac":true,"has_wifi":true,"has_parking":true,"surface_m2":48}'::jsonb, '[{"id":"breakfast","name":"Petit-déjeuner","kind":"extra","price_cents":800,"pricing_mode":"per_guest_night","max_qty":3}]'::jsonb),
('b1111111-1111-4111-8111-111111111102', 'Chambre Executive', 'Bureau, Wi-Fi fibre, accès lounge', 9000, 10, 2, '1 lit king', 'wifi, ac, bureau, lounge', 'Idéal séjours d''affaires.', true, 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'room', '{"has_ac":true,"has_wifi":true,"has_tv":true}'::jsonb, '[{"id":"airport","name":"Transfert aéroport","kind":"extra","price_cents":3500,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('b1111111-1111-4111-8111-111111111102', 'Suite Affaires', 'Deux pièces, minibar, salle de réunion attenante 1h/jour', 16000, 3, 3, '1 king', 'wifi, ac, minibar, réunion', 'Accès lounge inclus.', true, 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'suite', '{"has_ac":true,"has_wifi":true,"surface_m2":62}'::jsonb, '[]'::jsonb);

insert into public.hotel_spaces (
  business_id, name, space_type, description, price_cents, price_unit, capacity, amenities, conditions, published, image_path, offer_options
) values
('b1111111-1111-4111-8111-111111111101', 'Jardin Palmier', 'event', 'Espace extérieur 80 personnes, sono en option', 40000, 'event', 80, '["garden","sound"]'::jsonb, 'Montage à partir de 8h. Fin 22h.', true, 'https://images.unsplash.com/photo-1519167758481-83f29da8c2b3?auto=format&fit=crop&w=800&q=80', '[{"id":"sono","name":"Sonorisation","kind":"extra","price_cents":8000,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('b1111111-1111-4111-8111-111111111102', 'Salle Congo', 'meeting', 'Salle de réunion 40 places, projecteur et café', 25000, 'event', 40, '["projector","wifi","coffee"]'::jsonb, 'Réservation à la journée.', true, 'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=800&q=80', '[{"id":"traiteur","name":"Pause café + snacks","kind":"extra","price_cents":5000,"pricing_mode":"fixed","max_qty":1}]'::jsonb);

insert into public.listings (
  business_id, name, description, bedrooms, bathrooms, capacity, nightly_cents, weekly_cents, deposit_cents,
  amenities, conditions, published, image_path, gallery_paths, property_type, structured_attributes, offer_options
) values
('c1111111-1111-4111-8111-111111111101', 'Appart 2 chambres vue colline', 'Séjour lumineux, cuisine équipée, parking sécurisé', 2, 1, 4, 5500, 35000, 10000, '["wifi","parking","kitchen","ac"]'::jsonb, 'Non fumeur. Fêtes non autorisées.', true, 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'apartment', '{"has_wifi":true,"has_parking":true,"has_kitchen":true,"has_ac":true,"rooms_count":2}'::jsonb, '[{"id":"menage","name":"Ménage quotidien","kind":"extra","price_cents":1500,"pricing_mode":"per_night","max_qty":1}]'::jsonb),
('c1111111-1111-4111-8111-111111111101', 'Villa 3 chambres piscine', 'Villa avec jardin et petite piscine privée', 3, 2, 6, 12000, 75000, 25000, '["wifi","parking","pool","kitchen","generator"]'::jsonb, 'Piscine ouverte 8h–19h.', true, 'https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'villa', '{"has_wifi":true,"has_pool":true,"has_generator":true,"rooms_count":3}'::jsonb, '[{"id":"chef","name":"Cuisinier à domicile (soir)","kind":"extra","price_cents":4000,"pricing_mode":"per_night","max_qty":1}]'::jsonb),
('c1111111-1111-4111-8111-111111111102', 'Studio Plaza', 'Studio meublé, kitchenette, proche transports', 0, 1, 2, 3500, 22000, 5000, '["wifi","ac","kitchen"]'::jsonb, 'Arrivée autonome avec code.', true, 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'studio', '{"has_wifi":true,"has_ac":true,"has_kitchen":true}'::jsonb, '[]'::jsonb),
('c1111111-1111-4111-8111-111111111102', 'Appart 1 chambre Centre', 'Une chambre, salon, balcon', 1, 1, 3, 4500, 28000, 8000, '["wifi","ac","balcony"]'::jsonb, 'Caution à l''arrivée.', true, 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80', '[]'::jsonb, 'apartment', '{"has_wifi":true,"has_ac":true,"has_balcony":true,"rooms_count":1}'::jsonb, '[{"id":"linge","name":"Linge de maison premium","kind":"extra","price_cents":1000,"pricing_mode":"fixed","max_qty":1}]'::jsonb);

insert into public.staff_members (business_id, name, specialty, hours_text, active) values
('d1111111-1111-4111-8111-111111111101', 'Grace M.', 'Tresses & locks', '09h–19h', true),
('d1111111-1111-4111-8111-111111111101', 'Patrick K.', 'Coupe homme', '10h–18h', true),
('d1111111-1111-4111-8111-111111111102', 'Nadia S.', 'Maquillage & ongles', '10h–20h', true),
('d1111111-1111-4111-8111-111111111102', 'Esther L.', 'Soins spa', '11h–19h', true);

insert into public.beauty_services (
  business_id, name, category, description, duration_minutes, price_cents, max_price_cents, active, image_path, offer_options
) values
('d1111111-1111-4111-8111-111111111101', 'Tresses knotless', 'Coiffure', 'Pose complète knotless, durée selon longueur', 240, 8000, 15000, true, 'https://images.unsplash.com/photo-1522337660859-02fbefca4702?auto=format&fit=crop&w=800&q=80', '[{"id":"longueur","name":"Cheveux additionnels","kind":"extra","price_cents":3000,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('d1111111-1111-4111-8111-111111111101', 'Coupe + brushing', 'Coiffure', 'Coupe femme ou homme + brushing', 60, 2500, null, true, 'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=800&q=80', '[]'::jsonb),
('d1111111-1111-4111-8111-111111111101', 'Soin hydratant locks', 'Soins', 'Lavage, hydratation et resserrage léger', 90, 4000, null, true, 'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=800&q=80', '[]'::jsonb),
('d1111111-1111-4111-8111-111111111102', 'Manucure gel', 'Ongles', 'Pose gel, choix de couleurs', 75, 3500, null, true, 'https://images.unsplash.com/photo-1604654894610-df63bc536371?auto=format&fit=crop&w=800&q=80', '[{"id":"nail-art","name":"Nail art","kind":"extra","price_cents":1000,"pricing_mode":"fixed","max_qty":1}]'::jsonb),
('d1111111-1111-4111-8111-111111111102', 'Soin visage éclat', 'Spa', 'Nettoyage, masque et hydratation 60 min', 60, 4500, null, true, 'https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?auto=format&fit=crop&w=800&q=80', '[]'::jsonb),
('d1111111-1111-4111-8111-111111111102', 'Maquillage soirée', 'Maquillage', 'Maquillage complet tenue de soirée', 75, 5500, null, true, 'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?auto=format&fit=crop&w=800&q=80', '[{"id":"cils","name":"Pose de cils","kind":"extra","price_cents":1500,"pricing_mode":"fixed","max_qty":1}]'::jsonb);

insert into public.business_form_schemas (
  business_id, scope, offer_group, title, description, sections, payment_policy, enabled
)
select
  b.id,
  'business',
  '',
  case b.category
    when 'restaurant' then 'Demande restaurant'
    when 'hotel' then 'Demande de séjour'
    when 'apartment' then 'Demande de logement'
    else 'Demande de rendez-vous'
  end,
  'Formulaire de test NEXORA. Paiement sur place après confirmation.',
  '[]'::jsonb,
  'pay_at_establishment',
  true
from public.businesses b
where b.name like '[DEMO] %';
