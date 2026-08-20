"""
database.py
-----------
This is the only file that talks directly to MongoDB Atlas.
It reads your connection string from a .env file (so you never
paste your real password into code that might get shared),
connects, and exposes the collections the app needs.
"""

import os

from dotenv import load_dotenv
from pymongo import ASCENDING, MongoClient

# Load variables from a local .env file into the environment
load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")

if not MONGO_URI:
    raise ValueError(
        "MONGO_URI is missing. Create a .env file (see README) "
        "and paste your MongoDB Atlas connection string into it."
    )

# Connect to your Atlas cluster
client = MongoClient(MONGO_URI)

# This will create the database the first time data is written to it
db = client["lab_booking_system"]

# Four collections: accounts, equipment, bookings, and equipment requests
# (equipment_requests holds "we don't have this yet" suggestions students
# submit, which admins review and can turn into real equipment items)
users_collection = db["users"]
equipment_collection = db["equipment"]
bookings_collection = db["bookings"]
equipment_requests_collection = db["equipment_requests"]

# Make sure two people can't register with the same email/username.
# (safe to run every start-up — Mongo just no-ops if the index already exists)
users_collection.create_index([("email", ASCENDING)], unique=True)
users_collection.create_index([("username", ASCENDING)], unique=True)
