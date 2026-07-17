import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { MongoClient } from 'mongodb';

const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017';
const MENU_DB = process.env.MONGO_MENU_DB || 'items';
const ADMIN_DB = process.env.MONGO_ADMIN_DB || 'admin';
const MENU_COLLECTION = process.env.MENU_COLLECTION || 'items';
const ADMIN_COLLECTION = process.env.ADMIN_COLLECTION || 'admin';
const PORT = process.env.PORT || 4000;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

const app = express();
app.use(cors());
app.use(express.json());

const distDir = path.join(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
}

const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(null, file.mimetype.startsWith('image/'));
  }
});
app.use('/uploads', express.static(uploadDir));

function getUploadedImageUrls(categories) {
  const urls = new Set();

  for (const category of categories) {
    if (!Array.isArray(category?.items)) continue;
    for (const item of category.items) {
      if (typeof item?.imageUrl === 'string' && item.imageUrl.startsWith('/uploads/')) {
        urls.add(item.imageUrl);
      }
    }
  }

  return urls;
}

function getCloudinaryPublicIds(categories) {
  const publicIds = new Set();

  for (const category of categories) {
    if (!Array.isArray(category?.items)) continue;
    for (const item of category.items) {
      if (typeof item?.imagePublicId === 'string' && item.imagePublicId) {
        publicIds.add(item.imagePublicId);
      }
    }
  }

  return publicIds;
}

function uploadToCloudinary(fileBuffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'coffee-cart', resource_type: 'image' },
      (error, result) => (error ? reject(error) : resolve(result))
    );
    stream.end(fileBuffer);
  });
}

async function deleteCloudinaryImage(publicId) {
  if (typeof publicId !== 'string' || !publicId.startsWith('coffee-cart/')) return;

  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (error) {
    console.error(`Failed to delete unused Cloudinary image ${publicId}:`, error);
  }
}

async function deleteUploadedImage(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;

  const encodedName = imageUrl.slice('/uploads/'.length);
  let filename;
  try {
    filename = decodeURIComponent(encodedName);
  } catch {
    return;
  }

  if (!filename || path.basename(filename) !== filename) return;

  try {
    await fs.promises.unlink(path.join(uploadDir, filename));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Failed to delete unused upload ${filename}:`, error);
    }
  }
}

const client = new MongoClient(MONGO_URL);
const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;



app.get('/api/menu', async (req, res) => {
  try {
    const db = client.db(MENU_DB);
    const collection = db.collection(MENU_COLLECTION);
    const items = await collection.find().toArray();
    res.json(items.map(({ _id, ...rest }) => rest));
  } catch (error) {
    console.error('Failed to fetch menu:', error);
    res.status(500).json({ error: 'Failed to load menu' });
  }
});

app.post('/api/admin/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Missing username or password' });
  }

  try {
    const db = client.db(ADMIN_DB);
    const adminCollection = db.collection(ADMIN_COLLECTION);
    const admin = await adminCollection.findOne({ username });

    if (admin && admin.password === password) {
      return res.json({ message: 'נכנסת בהצלחה' });
    }
  } catch (error) {
    console.error('Failed to verify admin login:', error);
    return res.status(500).json({ error: 'שגיאת שרת' });
  }

  if (username === ADMIN_USER && password === ADMIN_PASS) {
    return res.json({ message: 'נכנסת בהצלחה' });
  }

  return res.status(401).json({ error: 'שם משתמש או סיסמה לא נכונים' });
});

app.post('/api/upload-image', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No valid image uploaded' });
  }

  try {
    const uploadedImage = await uploadToCloudinary(req.file.buffer);
    const fileUrl = uploadedImage.secure_url;
    const publicId = uploadedImage.public_id;

    // An unsaved replacement is not referenced by MongoDB and can be removed
    // immediately. A persisted image is kept until the menu save succeeds.
    const previousImageUrl = req.body.previousImageUrl;
    const previousImagePublicId = req.body.previousImagePublicId;
    if (typeof previousImagePublicId === 'string' && previousImagePublicId !== publicId) {
      const collection = client.db(MENU_DB).collection(MENU_COLLECTION);
      const isStillUsed = await collection.findOne(
        { 'items.imagePublicId': previousImagePublicId },
        { projection: { _id: 1 } }
      );
      if (!isStillUsed) await deleteCloudinaryImage(previousImagePublicId);
    } else if (typeof previousImageUrl === 'string' && previousImageUrl.startsWith('/uploads/')) {
      const collection = client.db(MENU_DB).collection(MENU_COLLECTION);
      const isStillUsed = await collection.findOne(
        { 'items.imageUrl': previousImageUrl },
        { projection: { _id: 1 } }
      );
      if (!isStillUsed) await deleteUploadedImage(previousImageUrl);
    }

    return res.json({ url: fileUrl, publicId });
  } catch (error) {
    console.error('Failed to upload image to Cloudinary:', error);
    return res.status(500).json({ error: 'Failed to upload image' });
  }
});

app.put('/api/menu', async (req, res) => {
  const categories = req.body;
  if (!Array.isArray(categories)) {
    return res.status(400).json({ error: 'Invalid menu payload' });
  }

  try {
    const db = client.db(MENU_DB);
    const collection = db.collection(MENU_COLLECTION);
    const existingCategories = await collection.find().toArray();
    const previousUploadUrls = getUploadedImageUrls(existingCategories);
    const currentUploadUrls = getUploadedImageUrls(categories);
    const previousPublicIds = getCloudinaryPublicIds(existingCategories);
    const currentPublicIds = getCloudinaryPublicIds(categories);

    await collection.deleteMany({});
    if (categories.length > 0) {
      await collection.insertMany(categories);
    }

    // Only delete uploads that were previously persisted and are no longer in
    // the newly saved menu. Never sweep unrelated files from the directory.
    await Promise.all(
      [...previousUploadUrls]
        .filter((imageUrl) => !currentUploadUrls.has(imageUrl))
        .map(deleteUploadedImage)
    );
    await Promise.all(
      [...previousPublicIds]
        .filter((publicId) => !currentPublicIds.has(publicId))
        .map(deleteCloudinaryImage)
    );

    return res.json({ message: 'Menu updated' });
  } catch (error) {
    console.error('Failed to update menu:', error);
    return res.status(500).json({ error: 'Failed to update menu' });
  }
});

app.delete('/api/menu/category/:categoryId', async (req, res) => {
  const { categoryId } = req.params;

  try {
    const db = client.db(MENU_DB);
    const collection = db.collection(MENU_COLLECTION);
    const categories = await collection.find().toArray();
    
    const updated = categories.map(({ _id, ...rest }) => rest).filter(cat => cat.id !== categoryId);
    
    await collection.deleteMany({});
    if (updated.length > 0) {
      await collection.insertMany(updated);
    }
    
    return res.json({ message: 'Category deleted' });
  } catch (error) {
    console.error('Failed to delete category:', error);
    return res.status(500).json({ error: 'Failed to delete category' });
  }
});

app.delete('/api/menu/item/:categoryId/:itemIndex', async (req, res) => {
  const { categoryId, itemIndex } = req.params;
  const index = parseInt(itemIndex, 10);

  try {
    const db = client.db(MENU_DB);
    const collection = db.collection(MENU_COLLECTION);
    const categories = await collection.find().toArray();
    
    const updated = categories.map(({ _id, ...rest }) => rest).map(cat => {
      if (cat.id === categoryId) {
        return {
          ...cat,
          items: cat.items.filter((_, i) => i !== index)
        };
      }
      return cat;
    });
    
    await collection.deleteMany({});
    await collection.insertMany(updated);
    
    return res.json({ message: 'Item deleted' });
  } catch (error) {
    console.error('Failed to delete item:', error);
    return res.status(500).json({ error: 'Failed to delete item' });
  }
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return res.status(404).send('Not found');
  }

  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    return res.sendFile(path.join(distDir, 'index.html'));
  }

  return res.status(404).send('Not found');
});

async function startServer() {
  try {
    await client.connect();
    const menuDb = client.db(MENU_DB);
    const adminDb = client.db(ADMIN_DB);
    const menuCollection = menuDb.collection(MENU_COLLECTION);
    const adminCollection = adminDb.collection(ADMIN_COLLECTION);

    await adminCollection.updateOne(
      { username: ADMIN_USER },
      { $set: { username: ADMIN_USER, password: ADMIN_PASS } },
      { upsert: true }
    );
    console.log(`Admin user ensured in ${ADMIN_DB}.${ADMIN_COLLECTION}`);

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`MongoDB connected at ${MONGO_URL} using menu DB ${MENU_DB} and admin DB ${ADMIN_DB}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
