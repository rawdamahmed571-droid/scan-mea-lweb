const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { GoogleGenAI } = require("@google/genai");

const apiKey = defineSecret("GEMINI_API_KEY");

const FOOD_DB = {
    rice: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0, sodium_mg: 1 },
    "grilled chicken": { calories: 165, protein: 31, carbs: 0, fat: 3.6, fiber: 0, sugar: 0, sodium_mg: 74 },
    egg: { calories: 155, protein: 13, carbs: 1.1, fat: 11, fiber: 0, sugar: 1.1, sodium_mg: 124 },
    toast: { calories: 265, protein: 9, carbs: 49, fat: 3.2, fiber: 2.7, sugar: 5, sodium_mg: 491 },
    pasta: { calories: 158, protein: 5.8, carbs: 31, fat: 0.9, fiber: 1.8, sugar: 0.6, sodium_mg: 1 },
    salad: { calories: 20, protein: 1.2, carbs: 3.6, fat: 0.2, fiber: 1.5, sugar: 2, sodium_mg: 15 },
};

function lookup(name, fallback) {
    const key = name.toLowerCase().trim();
    if (FOOD_DB[key]) return { ...FOOD_DB[key], source: "database" };
    return { ...fallback, source: "estimate" };
}

function calculate(items) {
    const total = {
        calories: 0, protein: 0, carbs: 0,
        fat: 0, fiber: 0, sugar: 0, sodium_mg: 0
    };

    const detailed = items.map((it) => {
        const n = lookup(it.name, it.per_100g);
        const { source, ...per } = n;

        const out = {
            name: it.name,
            grams: it.grams,
            source,
            per_100g: per
        };

        for (const k of Object.keys(total)) {
            const v = (per[k] * it.grams) / 100;
            out[k] = +v.toFixed(1);
            total[k] += v;
        }

        return out;
    });

    for (const k of Object.keys(total)) {
        total[k] = Math.round(total[k] * 10) / 10;
    }

    return { total, detailed };
}

const SYSTEM = `
You are the food recognition assistant for a meal analyzer.

Identify all foods in the user's text or photo.
Estimate each food's weight in grams.
Use simple English for food names and meal_name.
Respect quantities given by the user.
If the portion is vague, estimate a typical serving.
Never claim exact accuracy.
If allergies are provided, warn about possible matching foods.
Write notes and allergy_warning in Egyptian Arabic when lang is ar.
Otherwise use English.
Return only valid JSON matching the requested schema.
`;

const RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
        meal_name: { type: "STRING" },
        items: {
            type: "ARRAY",
            items: {
                type: "OBJECT",
                properties: {
                    name: { type: "STRING" },
                    grams: { type: "NUMBER" },
                    per_100g: {
                        type: "OBJECT",
                        properties: {
                            calories: { type: "NUMBER" },
                            protein: { type: "NUMBER" },
                            carbs: { type: "NUMBER" },
                            fat: { type: "NUMBER" },
                            fiber: { type: "NUMBER" },
                            sugar: { type: "NUMBER" },
                            sodium_mg: { type: "NUMBER" }
                        },
                        required: [
                            "calories", "protein", "carbs", "fat",
                            "fiber", "sugar", "sodium_mg"
                        ]
                    }
                },
                required: ["name", "grams", "per_100g"]
            }
        },
        confidence: {
            type: "STRING",
            enum: ["low", "medium", "high"]
        },
        notes: { type: "STRING" },
        allergy_warning: { type: "STRING" }
    },
    required: ["meal_name", "items", "confidence", "notes", "allergy_warning"]
};

exports.analyzeMeal = onCall(
    { secrets: [apiKey], timeoutSeconds: 60, memory: "512MiB" },
    async (req) => {
        if (!req.auth) {
            throw new HttpsError("unauthenticated", "Please log in.");
        }

        const {
            text, imageBase64, mediaType,
            portion, allergies, lang
        } = req.data || {};

        if (!text && !imageBase64) {
            throw new HttpsError("invalid-argument", "Send text or an image.");
        }

        if (imageBase64 && imageBase64.length > 6000000) {
            throw new HttpsError("invalid-argument", "Image too large.");
        }

        const ai = new GoogleGenAI({ apiKey: apiKey.value() });

        const parts = [];

        if (imageBase64) {
            parts.push({
                inlineData: {
                    mimeType: mediaType || "image/jpeg",
                    data: imageBase64
                }
            });
        }

        let prompt = text
            ? `Meal description: ${String(text).slice(0, 500)}`
            : "Analyze the meal in this photo.";

        if (portion) prompt += `\nPortion size: ${portion}`;
        if (allergies) prompt += `\nUser allergies: ${String(allergies).slice(0, 200)}`;

        prompt += `\nLanguage: ${lang === "ar" ? "ar" : "en"}`;

        parts.push({ text: prompt });

        try {
            const response = await ai.models.generateContent({
                model: "gemini-2.5-flash",
                contents: [{ role: "user", parts }],
                config: {
                    systemInstruction: SYSTEM,
                    responseMimeType: "application/json",
                    responseSchema: RESPONSE_SCHEMA,
                    temperature: 0.2
                }
            });

            const result = JSON.parse(response.text);

            if (!Array.isArray(result.items) || result.items.length === 0) {
                throw new Error("No food items detected.");
            }

            const { total, detailed } = calculate(result.items);

            return {
                meal_name: result.meal_name,
                calories: Math.round(total.calories),
                protein: total.protein,
                carbs: total.carbs,
                fat: total.fat,
                fiber: total.fiber,
                sugar: total.sugar,
                sodium_mg: Math.round(total.sodium_mg),
                confidence: result.confidence,
                notes: result.notes || "",
                allergy_warning: result.allergy_warning || "",
                items: detailed
            };

        } catch (error) {
            console.error("Gemini error:", error);
            throw new HttpsError("internal", "Meal analysis failed. Please try again.");
        }
    }
);
