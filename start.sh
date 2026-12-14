#!/bin/bash
# AI Office — One-command startup

echo ""
echo "🏢 Starting AI Office..."
echo ""

# Check Ollama
if ! command -v ollama &> /dev/null; then
  echo "⚠️  Ollama not found. Install it from https://ollama.com"
  echo "   Then run: ollama pull llama3"
  echo ""
fi

# Check .env
if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  echo "✅ Created backend/.env from .env.example"
fi

# Install if needed
if [ ! -d backend/node_modules ]; then
  echo "📦 Installing backend dependencies..."
  cd backend && npm install && cd ..
fi

if [ ! -d frontend/node_modules ]; then
  echo "📦 Installing frontend dependencies..."
  cd frontend && npm install && cd ..
fi

echo ""
echo "🚀 Launching servers..."
echo "   Backend  → http://localhost:3001"
echo "   Frontend → http://localhost:3000"
echo ""

# Start both in parallel
cd backend && node src/server.js &
BACKEND_PID=$!

cd frontend && npm run dev &
FRONTEND_PID=$!

# Open browser after a short wait
sleep 2
if command -v open &> /dev/null; then
  open http://localhost:3000
elif command -v xdg-open &> /dev/null; then
  xdg-open http://localhost:3000
fi

echo "✅ AI Office is running! Press Ctrl+C to stop."
echo ""

# Wait for both
wait $BACKEND_PID $FRONTEND_PID
