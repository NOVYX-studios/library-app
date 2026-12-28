-- Library -> Studio. Keeps the model as a ModuleScript, and shows it in front of the camera.
-- The shape on screen is temporary: Roblox does not save it with the place. The module is what stays.
local AssetService, EncodingService = game:GetService("AssetService"), game:GetService("EncodingService")
local text = game:GetService("HttpService"):GetAsync(URL .. "/data")

local folder = game:GetService("ServerStorage"):FindFirstChild("Library") or Instance.new("Folder")
folder.Name = "Library"
folder.Parent = game:GetService("ServerStorage")
local name, count = NAME, 1
while folder:FindFirstChild(name) do -- never replaces one that is there
	count += 1
	name = NAME .. count
end
local module = Instance.new("ModuleScript")
module.Name, module.Source = name, text
module.Parent = folder

local function color(hex: number): Color3
	return Color3.fromRGB(bit32.extract(hex, 16, 8), bit32.extract(hex, 8, 8), bit32.extract(hex, 0, 8))
end

local function build(d): MeshPart
	local b = EncodingService:DecompressBuffer(EncodingService:Base64Decode(buffer.fromstring(d.data)), Enum.CompressionAlgorithm.Zstd)
	local at = 0
	local function column(size: number, wide: boolean)
		local out, last = table.create(size), 0
		for i = 0, size - 1 do
			last = if wide then (last + buffer.readu8(b, at + i) + buffer.readu8(b, at + size + i) * 256) % 65536 else (last + buffer.readu8(b, at + i)) % 256
			out[i + 1] = last
		end
		at += if wide then size * 2 else size
		return out
	end
	local function columns(width: number, size: number, wide: boolean)
		local out = {}
		for a = 1, width do
			out[a] = column(size, wide)
		end
		return out
	end
	local function signed(x: number, half: number): number
		return if x >= half then x - half * 2 else x
	end
	local P, N, T, C = columns(3, d.v, true), columns(3, d.n, false), columns(6, d.t, true), columns(3, d.t, false)
	local mesh = AssetService:CreateEditableMesh() or error("Roblox has no memory left for shapes")
	local points, normals, colors = {}, {}, {}
	for i = 1, d.v do
		points[i - 1] = mesh:AddVertex(Vector3.new(signed(P[1][i], 32768), signed(P[2][i], 32768), signed(P[3][i], 32768)) / 3800)
	end
	for i = 1, d.n do
		normals[i - 1] = mesh:AddNormal(Vector3.new(signed(N[1][i], 128), signed(N[2][i], 128), signed(N[3][i], 128)).Unit)
	end
	local glow = string.find(d.name, "#", 1, true) ~= nil
	local plain = glow and #d.colors == 1 -- then the part itself carries the color, or it would count twice
	for i, hex in d.colors do
		colors[i - 1] = mesh:AddColor(if plain then Color3.new(1, 1, 1) else color(hex), 1)
	end
	for i = 1, d.t do
		local x, y, z = T[1][i], T[2][i], T[3][i]
		if x ~= y and y ~= z and x ~= z then
			local face = mesh:AddTriangle(points[x], points[y], points[z])
			mesh:SetFaceNormals(face, { normals[T[4][i]], normals[T[5][i]], normals[T[6][i]] })
			mesh:SetFaceColors(face, { colors[C[1][i]], colors[C[2][i]], colors[C[3][i]] })
		end
		if i % 1500 == 0 then
			task.wait()
		end
	end
	local result, content = AssetService:CreateDataModelContentAsync(Content.fromObject(mesh))
	mesh:Destroy()
	assert(result == Enum.CreateContentResult.Success, "Roblox refused the shape: " .. tostring(result))
	local part = AssetService:CreateMeshPartAsync(content, { CollisionFidelity = Enum.CollisionFidelity.Box })
	part.Name, part.Anchored, part.Color, part.Material = d.name, true, Color3.new(1, 1, 1), Enum.Material.SmoothPlastic
	local material = string.match(d.name, "@(%a+)") -- "Fer@Metal" names its own material
	if glow then
		part.Material, part.Color = Enum.Material.Neon, if plain then color(d.colors[1]) else part.Color
	elseif d.name == "Glass" then
		part.Transparency = 0.9
	elseif material then
		pcall(function()
			part.Material = Enum.Material[material]
		end)
	end
	part.CFrame = CFrame.new(d.center)
	return part
end

local model = Instance.new("Model")
model.Name = name
local ok, why = pcall(function()
	for _, d in require(module) do
		build(d).Parent = model
	end
end)
if not ok then
	module:Destroy()
	error(why)
end
model.WorldPivot = CFrame.identity
local box, size = model:GetBoundingBox()
local camera = workspace.CurrentCamera
model:PivotTo(CFrame.new((camera.CFrame * CFrame.new(0, 0, -size.Magnitude * 1.5 - 4)).Position - box.Position))
model.Parent = workspace
game:GetService("ChangeHistoryService"):SetWaypoint("Library: " .. name)
return { module = module:GetFullName(), shown = model:GetFullName(), parts = #model:GetChildren(), size = tostring(size), at = tostring(model:GetPivot().Position) }
