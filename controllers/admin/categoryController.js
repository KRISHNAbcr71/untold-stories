const Category = require('../../models/Category')
const CategoryOffer = require('../../models/CategoryOffer')
const mongoose = require('mongoose')

const loadCategories = async (req,res)=>{
    try {
        const search = req.query.search || ''
        const currentPage = parseInt(req.query.page) || 1
        const limit = 5
        const skip = (currentPage-1)*limit

        const query = {
            isDeleted:false
        }

        if(search.trim()){
            query.name = {
                $regex:search.trim(),
                $options:'i'
            }
        }
        
        const totalCategories = await Category.countDocuments(query)
        const totalPages = Math.ceil(totalCategories/limit)
        const categories = await Category.find(query)
            .sort({createdAt: -1})
            .skip(skip)
            .limit(limit)

        const categoryCount = await Category.countDocuments({isDeleted:false})
        const listedCategories = await Category.countDocuments({
            isDeleted:false,
            isListed:true
        })
        const unlistedCategories = await Category.countDocuments({
            isDeleted:false,
            isListed:false
        })

        const today = new Date();

        today.setHours(0, 0, 0, 0);

        const activeOffers = await CategoryOffer.find({
            category: { $in: categories.map(category => category._id) },
            isActive: true,
            isDeleted: false,
            startDate: { $lte: today },
            endDate: { $gte: today }
        });

        const categoryOfferMap = {};

        activeOffers.forEach((offer) => {
            categoryOfferMap[offer.category.toString()] = offer.discountPercentage;
        });

        res.render('categories',{
            categories,
            search,
            currentPage,
            totalPages,
            totalCategories,
            categoryCount,
            listedCategories,
            unlistedCategories,
            activeOffers,
            categoryOfferMap
        })

    } catch (error) {
        console.error('Error loading categories:', error);
        res.status(500).send('Internal Server Error');
    }
}


const addCategory = async(req,res)=>{
    try {
        const {name,description} = req.body
        
        if(
            typeof name !== 'string' ||
            typeof description !== 'string' ||
            !name.trim() ||
            !description.trim()
        ){
            return res.status(400).json({
                success:false,
                message:'Category name and description are required.'
            })
        }

        const categoryName = name.trim()
        const categoryDescription = description.trim()

        if(categoryName.length<2 || categoryName.length>50){
            return res.status(400).json({
                success:false,
                message:'Category name must be between 2 and 50 characters.'
            })
        }

        if(categoryDescription.length<10 || categoryDescription.length>300){
            return res.status(400).json({
                success:false,
                message:'Description must be between 10 and 300 characters.'
            })
        }

        const textPattern = /^[a-zA-Z ]+$/;
        if(!textPattern.test(categoryName)){
            return res.status(400).json({
                success:false,
                message:'Category name can contain only letters and spaces.'
            })
        }
        if(!textPattern.test(categoryDescription)){
            return res.status(400).json({
                success:false,
                message:'Description can contain only letters and spaces.'
            })
        }

        const existingCategory = await Category.findOne({
            name:{$regex: `^${categoryName}$`, $options:'i'},
            isDeleted:false
        })
        if(existingCategory){
            return res.status(409).json({
                success:false,
                message:'This category already exists.'
            })
        }

        const category = new Category({
            name: categoryName,
            description: categoryDescription
        })
        await category.save()

        return res.status(201).json({
            success:true,
            message:'Category added successfully.'
        })

    } catch (error) {
        console.error('Error adding category:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong. Please try again.'
        });
    }
}



const updateCategory = async(req,res)=>{
    try {
        const {id} = req.params
        const {name,description} = req.body

        if(!mongoose.Types.ObjectId.isValid(id)){
            return res.status(400).json({
                success:false,
                message:'Invalid category ID.'
            })
        }

        if(typeof name !== 'string' || typeof description !== 'string'){
            return res.status(400).json({
                success:false,
                message:'Category name and description are required.'
            })
        }

        const categoryName = name.trim()
        const categoryDescription = description.trim()

        if(!categoryName || !categoryDescription){
            return res.status(400).json({
                success:false,
                message:'Category name and description are required.'
            })
        }

        if(categoryName.length<2 || categoryName.length>50){
            return res.status(400).json({
                success:false,
                message:'Category name must be between 2 and 50 characters.'
            })
        }

        if(categoryDescription.length<10 || categoryDescription.length>500){
            return res.status(400).json({
                success:false,
                message:'Description must be between 10 and 300 characters.'
            })
        }

        const textPattern = /^[a-zA-Z ]+$/;
        if(!textPattern.test(categoryName)){
            return res.status(400).json({
                success:false,
                message:'Category name can contain only letters and spaces.'
            })
        }

        if(!textPattern.test(categoryDescription)){
            return res.status(400).json({
                success:false,
                message:'Description can contain only letters and spaces.'
            })
        }

        const existingCategory = await Category.findOne({
            name:{
                $regex:`^${categoryName}$`,
                $options:'i'
            },
            isDeleted:false,
            _id:{$ne:id}
        })
        if(existingCategory){
            return res.status(409).json({
                success:false,
                message:'This category already exists.'
            })
        }

        const category = await Category.findOne({
            _id:id,
            isDeleted:false
        })
        if(!category){
            return res.status(400).json({
                success:false,
                message:'Category not found'
            })
        }

        category.name = categoryName
        category.description = categoryDescription

        await category.save()

        return res.status(200).json({
            success:true,
            message:'Category updated successfully'
        })
        
    } catch (error) {
        console.error('Error updating category:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong. Please try again.'
        });
    }
}



const updateCategoryListingStatus = async (req,res)=>{
    try {
        const {id} = req.params
        const {isListed} = req.body

        if(!mongoose.Types.ObjectId.isValid(id)){
            return res.status(400).json({
                success:false,
                message:'Invalid category ID.'
            })
        }

        if(typeof isListed !== 'boolean'){
            return res.status(400).json({
                success:false,
                message:'Listing status must be true or false.'
            })
        }

        const category = await Category.findOne({
            _id:id,
            isDeleted:false
        })
        if(!category){
            return res.status(400).json({
                success:false,
                message:'Category not found'
            })
        }

        category.isListed = isListed
        await category.save()

        return res.status(200).json({
            success:true,
            message:isListed ? 'Category listed successfully' : 'Category unlisted successfully'
        })

    } catch (error) {
        console.error('Error updating category listing status: ',error)
        return res.status(500).json({
            success:false,
            message:'Something went wrong. Please try again.'
        })
    }
}



const deleteCategory = async (req,res)=>{
    try {
        const {id} = req.params
        if(!mongoose.Types.ObjectId.isValid(id)){
            return res.status(400).json({
                success:false,
                message:'Invalid category ID'
            })
        }

        const category = await Category.findOne({
            _id:id,
            isDeleted:false
        })
        if(!category){
            return res.status(404).json({
                success:false,
                message:'Category not found'
            })
        }

        category.isDeleted = true
        category.deletedAt = new Date()
        await category.save()

        return res.status(200).json({
            success:true,
            message:'Category deleted successfully'
        })
        
    } catch (error) {
        console.error('Error deleting category:', error);
        return res.status(500).json({
            success: false,
            message: 'Something went wrong. Please try again.'
        });
    }
}



module.exports = {
    loadCategories,
    addCategory,
    updateCategory,
    updateCategoryListingStatus,
    deleteCategory
}