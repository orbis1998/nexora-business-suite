const photo = (id: string, width = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=75`;

export const photos = {
  hero: photo("photo-1414235077428-338989a2e8c0", 1600),
  restaurant: photo("photo-1517248135467-4c7edcad34c4"),
  hotel: photo("photo-1566073771259-6a8506099945"),
  apartment: photo("photo-1502672260266-1c1ef2d93688"),
  beauty: photo("photo-1560066984-138dadb4c035"),
};
