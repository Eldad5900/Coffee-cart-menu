import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { MongoClient } from 'mongodb';

const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017';
const MENU_DB = process.env.MONGO_MENU_DB || 'items';
const ADMIN_DB = process.env.MONGO_ADMIN_DB || 'admin';
const MENU_COLLECTION = process.env.MENU_COLLECTION || 'items';
const ADMIN_COLLECTION = process.env.ADMIN_COLLECTION || 'admin';
const PORT = process.env.PORT || 4000;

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

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeName = `${Date.now()}-${file.originalname.replace(/\s+/g, '-')}`;
    cb(null, safeName);
  }
});

const upload = multer({ storage });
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
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const fileUrl = `/uploads/${encodeURIComponent(req.file.filename)}`;

  // A newly uploaded replacement may itself be an unsaved replacement. Delete
  // it only when the persisted menu does not still reference it.
  const previousImageUrl = req.body.previousImageUrl;
  if (typeof previousImageUrl === 'string' && previousImageUrl !== fileUrl) {
    try {
      const collection = client.db(MENU_DB).collection(MENU_COLLECTION);
      const isStillUsed = await collection.findOne(
        { 'items.imageUrl': previousImageUrl },
        { projection: { _id: 1 } }
      );
      if (!isStillUsed) await deleteUploadedImage(previousImageUrl);
    } catch (error) {
      console.error('Failed to check previous image usage:', error);
    }
  }

  return res.json({ url: fileUrl });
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
