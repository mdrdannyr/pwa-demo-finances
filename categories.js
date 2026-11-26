(() => {
  // Edit this list to change how merchant names are categorised.
  const CATEGORIES = [
    { name: "Groceries", keywords: ["tesco", "sainsbury", "asda", "morrisons", "waitrose", "aldi", "lidl", "iceland", "co-op", "food", "supermarket"] },
    { name: "Transport", keywords: ["tfl", "uber", "train", "rail", "national rail", "fuel", "petrol", "shell", "bp", "parking", "bus", "tube", "taxi"] },
    { name: "Dining", keywords: ["restaurant", "cafe", "coffee", "deliveroo", "just eat", "uber eats", "pub", "takeaway", "pizza", "mcdonald"] },
    { name: "Shopping", keywords: ["amazon", "ebay", "argos", "john lewis", "next", "h&m", "zara", "ikea", "currys"] },
    { name: "Bills", keywords: ["electric", "gas", "water", "council", "insurance", "broadband", "mobile", "phone", "netflix", "spotify", "subscription", "utility"] },
    { name: "Health", keywords: ["pharmacy", "boots", "dentist", "doctor", "gym", "clinic", "prescription"] },
    { name: "Travel", keywords: ["airline", "hotel", "booking.com", "airbnb", "ryanair", "easyjet", "trainline", "expedia"] },
    { name: "Income", keywords: ["salary", "payment received", "refund", "cashback", "interest paid"] },
    { name: "Other", keywords: [] }
  ];

  function categorize(description) {
    const text = String(description || "").toLowerCase();
    for (const category of CATEGORIES) {
      if (category.keywords.some((word) => text.includes(word))) return category.name;
    }
    return "Other";
  }

  window.AppCategories = {
    list: CATEGORIES.map((c) => c.name),
    categorize
  };
})();
