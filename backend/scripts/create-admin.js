require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
(async()=>{
  const [,,full_name,email,password] = process.argv;
  if(!full_name || !email || !password || password.length<10){
    console.error('Usage: node scripts/create-admin.js "Admin Name" admin@example.com "StrongPassword10+" (run from backend/, or use node backend/scripts/create-admin.js from the project root)');
    process.exit(1);
  }
  const db=await mysql.createConnection({
    host:process.env.DB_HOST||'localhost',port:Number(process.env.DB_PORT||3306),
    user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',
    database:process.env.DB_NAME||'solar_inspection'
  });
  try{
    const hash=await bcrypt.hash(password,12);
    await db.execute('INSERT INTO users(full_name,email,password_hash,role) VALUES (?,?,?,?)',[full_name,email,hash,'admin']);
    console.log('Admin account created:',email);
  }catch(e){console.error(e.message);process.exitCode=1;}
  finally{await db.end();}
})();
