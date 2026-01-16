const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
    res.send("e-Loo Backend API is Running...");
});

// MongoDB Connection (Replace with your URI)
const PORT = process.env.PORT || 5000;
mongoose.connect('mongodb://localhost:27017/e-loo-system')
    .then(() => {
        console.log("MongoDB Connected Successfully");
        app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
    })
    .catch(err => console.log("Database Connection Error: ", err));