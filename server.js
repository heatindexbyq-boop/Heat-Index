require("dotenv").config();
const express = require("express");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);

const app = express();

app.use(express.static(__dirname));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.post("/api/create-checkout-session", async (req, res) => {
  try {
    const { itemName, amount, quantity = 1, customerEmail } = req.body;

    const unitAmount = Math.round(parseFloat(amount) * 100);
    if (!unitAmount || unitAmount <= 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const session = await const session = await stripe.checkout.sessions.create({
  mode: "payment",
  ui_mode: "hosted",
  success_url: `${process.env.DOMAIN || "https://heat-index.onrender.com"}/?success=true&session_id={CHECKOUT_SESSION_ID}`,
  cancel_url: `${process.env.DOMAIN || "https://heat-index.onrender.com"}/`,
  line_items: [
    {
      price_data: {
        currency: "usd",
        product_data: {
          name: itemName || "Heat Index Item",
        },
        unit_amount: unitAmount,
      },
      quantity: parseInt(quantity, 10) || 1,
    },
  ],
  billing_address_collection: "auto",
  phone_number_collection: { enabled: true },
  automatic_tax: { enabled: false },
  allow_promotion_codes: false,
  submit_type: "auto",
  shipping_address_collection: {
    allowed_countries: ["CA", "MX", "US"],
  },
  integration_identifier: "hosted_web_0002",
  origin_context: "web",
  ...(customerEmail && { customer_email: customerEmail }),
});
      mode: "payment",
      ui_mode: "hosted",
      success_url: `${process.env.DOMAIN || "http://localhost:4242"}/?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.DOMAIN || "http://localhost:4242"}/`,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: itemName || "Heat Index Item",
            },
            unit_amount: unitAmount,
          },
          quantity: parseInt(quantity, 10) || 1,
        },
      ],
      billing_address_collection: "auto",
      phone_number_collection: { enabled: true },
      automatic_tax: { enabled: false },
      allow_promotion_codes: false,
      submit_type: "auto",
      shipping_address_collection: {
        allowed_countries: ["CA", "MX", "US"],
      },
     
      },
      integration_identifier: "hosted_web_0002",
      origin_context: "web",
      ...(customerEmail && { customer_email: customerEmail }),
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 4242;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
