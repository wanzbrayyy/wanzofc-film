import express from 'express';
import http from 'http';
import https from 'https';
import fs from 'fs';
import { Server } from 'socket.io';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import multer from 'multer';
import { GridFsStorage } from 'multer-gridfs-storage';

// Import Routes
import authRoutes from './routes/authRoutes.js';
import movieProxyRoutes from './routes/movieProxyRoutes.js';
import commentRoutes from './routes/commentRoutes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const HTTPS_PORT = 3443;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, Range');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

// Database Connection
mongoose.connect(process.env.MONGO_URI, { connectTimeoutMS: 20000, socketTimeoutMS: 45000 })
    .then(() => console.log('✅ MongoDB Connected'))
    .catch(err => console.error('❌ MongoDB Connection Error:', err));

// --- GRIDFS STORAGE FOR CHAT FILES ---
const storage = new GridFsStorage({
  url: process.env.MONGO_URI,
  file: (req, file) => {
    return {
      bucketName: 'chat_uploads',
      filename: `${Date.now()}-${file.originalname}`
    };
  }
});
const upload = multer({ storage });

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api', movieProxyRoutes);

// New File Upload Route for Chat
app.post('/api/chat/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).send({ message: 'No file uploaded.' });
  }
  // URL untuk mengakses file nantinya
  const fileUrl = `/api/chat/files/${req.file.filename}`;
  res.status(200).json({
    message: 'File uploaded successfully',
    filename: req.file.filename,
    url: fileUrl
  });
});

// Route to get the file from GridFS
app.get('/api/chat/files/:filename', async (req, res) => {
    try {
        const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
            bucketName: 'chat_uploads'
        });
        const downloadStream = bucket.openDownloadStreamByName(req.params.filename);

        downloadStream.on('error', () => {
            res.status(404).json({ err: 'File not found' });
        });

        downloadStream.pipe(res);
    } catch (error) {
        res.status(500).json({ message: 'Error retrieving file' });
    }
});

app.get('/', (req, res) => res.send('Wanzofc API Gateway Running'));

// --- SERVER SETUP ---
const httpServer = http.createServer(app);
httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 HTTP Server running on http://0.0.0.0:${PORT}`);
});

try {
    const privateKey = fs.readFileSync('server.key', 'utf8');
    const certificate = fs.readFileSync('server.cert', 'utf8');
    const credentials = { key: privateKey, cert: certificate };
    
    const httpsServer = https.createServer(credentials, app);
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
        console.log(`🚀 HTTPS Server running on https://0.0.0.0:${HTTPS_PORT}`);
    });
    
    setupSocketIO(new Server(httpsServer, { cors: { origin: '*' } }));
} catch (error) {
    console.log("SSL certs not found, running HTTP only.");
    setupSocketIO(new Server(httpServer, { cors: { origin: '*' } }));
}

// --- SOCKET.IO LOGIC ---
function setupSocketIO(io) {
    io.on('connection', (socket) => {
        console.log('User connected:', socket.id);

        socket.on('join_chat', (username) => {
            socket.broadcast.emit('chat_message', {
                username: 'System',
                text: `${username} has joined.`,
                isSystem: true
            });
        });

        socket.on('send_message', (data) => {
            // Broadcast ke semua client lain
            socket.broadcast.emit('chat_message', data);
        });

        socket.on('disconnect', () => {
            console.log('User disconnected:', socket.id);
        });
    });
}

export default app;
