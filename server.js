const express = require("express");
const http = require("http");
const cors = require("cors");
const socketIo = require("socket.io");
const { finished } = require("stream");

const app = express();
const server = http.createServer(app);
app.use(cors());

const PORT = 5000;

const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

let waitingPlayer = null;
const rooms = {};

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  // Handle joinGame
  socket.on("joinGame", () => {
    if (!waitingPlayer) {
      waitingPlayer = socket;
      socket.emit("waiting", { message: "Waiting for another player..." });
      console.log(`Player ${socket.id} is waiting...`);
    } else {
      const roomId = `room-${waitingPlayer.id}-${socket.id}`;
      socket.join(roomId);
      waitingPlayer.join(roomId);

      rooms[roomId] = {
        players: {
          [waitingPlayer.id]: { finished: false, result: null },
          [socket.id]: { finished: false, result: null },
        },
      };

      io.to(roomId).emit("game-start", { roomId });
      waitingPlayer.data.roomId = roomId;
      socket.data.roomId = roomId;

      console.log(`Room created: ${roomId}`);
      console.log(`Players: ${waitingPlayer.id}, ${socket.id}`);

      // Reset waitingPlayer for next pairing
      waitingPlayer = null;
    }
  });
  socket.on("create-room" , ()=> {
    const roomCode = `stfu${Math.floor(1000+Math.random()*8999)}`;
    rooms[roomCode] = {
      players : {}
    };
  
    rooms[roomCode].players[socket.id] = { finished : false, result : null }; // ✅ add creator
    socket.join(roomCode);
    socket.emit("room-created" , { roomCode });
    socket.data.roomId = roomCode;   // ✅ use one property everywhere
  })
  socket.on("join-through-code" , (roomCode)=> {
    console.log("The code coming from the frontend is : " , roomCode.joinRoomCode)
    if (rooms[roomCode.joinRoomCode]) {
      if (Object.keys(rooms[roomCode.joinRoomCode].players).length >= 2) {
        socket.emit("unable-to-join" , {message : "The room is already full"});
        return;
      }
      rooms[roomCode.joinRoomCode].players[socket.id] = { finished : false, result : null }; // ✅ register joiner
      socket.join(roomCode.joinRoomCode);
      socket.data.roomId = roomCode.joinRoomCode;
      console.log("The socket assigned my room code is : " , socket.data.roomId)  // ✅ unified
      io.to(roomCode.joinRoomCode).emit("both-players-joined" , { roomCode });
    }
  })

  // Handle game results
  socket.on("game-results", (data) => {
    const roomId = socket.data.roomId 
    console.log("The socket room code is  " , socket.data.roomId)
    if (!roomId || !rooms[roomId]) return;

    rooms[roomId].players[socket.id].finished = true;
    rooms[roomId].players[socket.id].result = data;
   console.log("The data from the frontend is : " , data);
    const players = rooms[roomId].players;
    const playerIds = Object.keys(players);

    const allFinished = playerIds.every((id) => players[id].finished);

    if (allFinished) {
      const [p1, p2] = playerIds;
      const r1 = players[p1].result;
      const r2 = players[p2]?.result;

      // Validate both results exist and have required properties
      if (!r1 || !r2 || typeof r1.wpm !== 'number' || typeof r2.wpm !== 'number') {
        console.error(`Invalid results for comparison in room ${roomId}:`, { r1, r2 });
        return;
      }

      // Compare results
      let winner;
      if (r1.wpm > r2.wpm) winner = p1;
      else if (r2.wpm > r1.wpm) winner = p2;
      else if (r1.accuracy > r2.accuracy) winner = p1;
      else if (r2.accuracy > r1.accuracy) winner = p2;
      else winner = "draw";

      io.to(roomId).emit("result", {
        [p1]: r1,
        [p2]: r2,
        winner,
      });

      console.log(`Results for room ${roomId}:`, { [p1]: r1, [p2]: r2, winner });

      // Reset for next round (optional)
      players[p1].finished = false;
      players[p1].result = null;
      players[p2].finished = false;
      players[p2].result = null;
    }
  });

  // Handle disconnects
  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);

    // If the waiting player leaves
    if (waitingPlayer && waitingPlayer.id === socket.id) {
      waitingPlayer = null;
      console.log("Waiting player left. Resetting waiting slot.");
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
